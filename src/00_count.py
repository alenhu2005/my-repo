"""00_count.py — 查詢各地方法院、各年度主文含「犯竊盜罪」的竊盜判決母體筆數（只計數不下載）"""
import importlib.util, json, sys, os
from concurrent.futures import ThreadPoolExecutor
spec = importlib.util.spec_from_file_location('s', os.path.join(os.path.dirname(__file__), '01_scrape.py'))
s = importlib.util.module_from_spec(spec); spec.loader.exec_module(s)

def q(court, y, m1=1, m2=12):
    # 以整年度查詢 (query() 接受單月，這裡改寫日期區間)
    import re
    data = dict(s.tokens())
    last = 30 if m2 == 11 else 31
    data.update({'__VIEWSTATEENCRYPTED': '', 'jud_court': court, 'jud_sys': 'M', 'dy1': str(y), 'dm1': str(m1), 'dd1': '1',
                 'dy2': str(y), 'dm2': str(m2), 'dd2': str(last), 'jud_title': '竊盜', 'jud_jmain': '犯竊盜罪',
                 'judtype': 'JUDBOOK', 'whosub': '1', 'ctl00$cp_content$btnQry': '送出查詢'})
    r = s.session().post(s.BASE + 'Default_AD.aspx', data=data, timeout=60)
    mq = re.search(r'q=([0-9a-f]+)', r.text)
    if not mq: return 0
    lst = s.get(s.BASE + 'qryresultlst.aspx', params={'ty': 'JUDBOOK', 'q': mq.group(1)})
    mn = re.search(r'共\s*(\d+)\s*筆', lst)
    return int(mn.group(1)) if mn else 0

years = list(range(105, 116))
jobs = [(c, y) for c in s.COURTS for y in years]
with ThreadPoolExecutor(3) as ex:
    res = list(ex.map(lambda j: (j[0], j[1], q(j[0], j[1], 1, 11 if j[1] == 115 else 12)), jobs))
json.dump(res, open(os.path.join(os.path.dirname(__file__), '..', 'data', 'yearly_counts.json'), 'w'))
import collections
tab = collections.defaultdict(dict)
for c, y, n in res: tab[c][y] = n
print('court ' + ' '.join(f'{y:>6}' for y in years) + '   total')
for c in s.COURTS: print(f'{c:5} ' + ' '.join(f'{tab[c][y]:>6}' for y in years) + f' {sum(tab[c].values()):>7}')
print('total ' + ' '.join(f'{sum(tab[c][y] for c in s.COURTS):>6}' for y in years))
