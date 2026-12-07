"""
01_scrape.py — 從司法院「法學資料檢索系統」(judgment.judicial.gov.tw) 抽樣下載竊盜判決書

下載設計（全數下載，非抽樣）：
  單位 = 地方法院(22 所) × 月份 (民國108/01 ~ 115/11，共 95 個月)
  查詢條件：刑事、裁判案由含「竊盜」、主文含「犯竊盜罪」（主文寫「犯加重竊盜罪」者不會命中）
  ※ 澎湖、金門、連江三院的主文欄位未建索引，主文條件會查無資料，故只用案由查詢，主文留待清洗階段判斷。
  ※ 其他法院亦有部分月份主文未建索引；主文條件查得 0 筆時，自動改以案由重查。
  每個單位逐頁讀取查詢結果 (每頁 20 筆、單次查詢上限 500 筆) 並下載全部判決全文。
"""
import re, json, random, time, html, sys, os, threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

BASE = 'https://judgment.judicial.gov.tw/FJUD/'
COURTS = ['TPD','SLD','PCD','ILD','KLD','TYD','SCD','MLD','TCD','CHD','NTD','ULD',
          'CYD','TND','KSD','CTD','HLD','TTD','PTD','PHD','KMD','LCD']
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'raw')
ISLANDS = {'PHD', 'KMD', 'LCD'}
random.seed(2026)

_local = threading.local()

def session():
    if not hasattr(_local, 's'):
        s = requests.Session()
        s.headers['User-Agent'] = 'Mozilla/5.0 (academic research; course project)'
        _local.s = s
        _local.tok = None
    return _local.s

def tokens():
    s = session()
    if _local.tok is None:
        h = s.get(BASE + 'Default_AD.aspx', timeout=40).text
        g = lambda n: re.search(r'name="%s" id="%s" value="([^"]*)"' % (n, n), h).group(1)
        _local.tok = {k: g(k) for k in ['__VIEWSTATE', '__VIEWSTATEGENERATOR', '__EVENTVALIDATION']}
    return _local.tok

def get(url, **kw):
    for i in range(5):
        try:
            r = session().get(url, timeout=40, **kw)
            if r.status_code == 200:
                return r.text
        except requests.RequestException:
            pass
        time.sleep(2 * (i + 1))
    raise RuntimeError('GET failed ' + url)

def query(court, y, m, title_only=False):
    """回傳 (母體筆數, q 代碼, 第一頁 html)"""
    last = [31, 29 if (y + 1911) % 4 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    for attempt in range(5):
        try:
            data = dict(tokens())
            data.update({'__VIEWSTATEENCRYPTED': '', 'jud_court': court, 'jud_sys': 'M', 'jud_year': '',
                         'sel_judword': '', 'jud_case': '', 'jud_no': '', 'jud_no_end': '',
                         'dy1': str(y), 'dm1': str(m), 'dd1': '1', 'dy2': str(y), 'dm2': str(m), 'dd2': str(last),
                         'jud_title': '竊盜', 'jud_jmain': '' if (court in ISLANDS or title_only) else '犯竊盜罪', 'jud_kw': '', 'KbStart': '', 'KbEnd': '',
                         'judtype': 'JUDBOOK', 'whosub': '1', 'ctl00$cp_content$btnQry': '送出查詢'})
            r = session().post(BASE + 'Default_AD.aspx', data=data, timeout=40)
            mq = re.search(r'qryresultlst\.aspx\?ty=JUDBOOK&q=([0-9a-f]+)', r.text)
            if not mq:
                if re.search(r'查詢結果\s*</[^>]+>\s*0|查詢結果\s*0', re.sub(r'<[^>]+>', ' ', r.text)):
                    return 0, None, ''
                _local.tok = None
                raise RuntimeError('no q')
            q = mq.group(1)
            lst = get(BASE + 'qryresultlst.aspx', params={'ty': 'JUDBOOK', 'q': q})
            mn = re.search(r'共\s*(\d+)\s*筆', lst)
            # 結果只有一頁（≤20 筆）時，網頁不顯示「共 N 筆」，改以本頁判決連結數為筆數
            return (int(mn.group(1)) if mn else len(links(lst))), q, lst
        except Exception as e:
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f'query failed {court} {y}/{m}')

def links(lst):
    return [html.unescape(u) for u in re.findall(r'href="(data\.aspx\?ty=JD&amp;id=[^"]*)"', lst)]

def doc_text(url):
    h = get(BASE + url)
    i = h.find('<div class="htmlcontent"')
    if i < 0:
        i = h.find('<div class="text-pre')
    j = h.find('歷審裁判', i)
    body = h[i:j if j > 0 else None]
    body = re.sub(r'<br\s*/?>', '\n', body)
    body = html.unescape(re.sub(r'<[^>]+>', '', body))
    body = re.sub(r'[ \t　\xa0]+', '', body)
    body = re.sub(r'\n\s*\n+', '\n', body).strip()
    return body

def stratum(court, y, m):
    fn = os.path.join(OUT, f'{court}_{y}_{m:02d}.json')
    if os.path.exists(fn):
        return 'skip'
    n, q, lst = query(court, y, m)
    title_only = court in ISLANDS
    if n == 0 and court not in ISLANDS:
        # 部分月份主文欄位未建索引：改以案由查詢，主文留待清洗階段判斷
        n, q, lst = query(court, y, m, title_only=True)
        title_only = True
    rec = {'court': court, 'roc_year': y, 'month': m, 'N': n, 'docs': [], 'title_only': title_only}
    if n > 500:
        rec['truncated'] = True
    if n > 0:
        pages = (min(n, 500) + 19) // 20
        ls = links(lst)
        for p in range(2, pages + 1):
            ls += links(get(BASE + 'qryresultlst.aspx', params={'q': q, 'sort': 'DS', 'page': p}))
        seen = set()
        for u in ls:
            jid = requests.utils.unquote(re.search(r'id=([^&]+)', u).group(1))
            if jid in seen:
                continue
            seen.add(jid)
            try:
                rec['docs'].append({'jid': jid, 'text': doc_text(u)})
            except Exception as e:
                rec['docs'].append({'jid': jid, 'error': str(e)})
    with open(fn + '.tmp', 'w', encoding='utf-8') as f:
        json.dump(rec, f, ensure_ascii=False)
    os.replace(fn + '.tmp', fn)
    return f'{court} {y}/{m:02d} N={n} got={len(rec["docs"])}'

if __name__ == '__main__':
    years = [int(a) for a in sys.argv[1].split(',')] if len(sys.argv) > 1 else list(range(108, 116))
    workers = int(os.environ.get('WORKERS', 6))
    jobs = [(c, y, m) for y in years for m in range(1, 13) for c in COURTS if not (y == 115 and m == 12)]
    random.shuffle(jobs)
    t0 = time.time(); done = 0
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(stratum, *j): j for j in jobs}
        for f in as_completed(futs):
            done += 1
            try:
                msg = f.result()
            except Exception as e:
                msg = f'ERROR {futs[f]} {e}'
            print(f'[{done}/{len(jobs)} {time.time()-t0:.0f}s] {msg}', flush=True)
