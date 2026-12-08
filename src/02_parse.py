"""
02_parse.py — 判決書全文 → 結構化欄位（資料清洗核心）

輸出 data/processed/parsed.parquet，每筆判決一列，並附上各篩選旗標 (flag_*)，
真正的排除在 03_clean.py 進行，方便在報告中列出每一步刪了多少筆。
"""
import re, json, glob, os, sys, hashlib
import numpy as np
import pandas as pd
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
from textnum import cn2num, NUM_RE

ROOT = os.path.join(os.path.dirname(__file__), '..')

COURT_NAME = {'TPD': '臺北', 'SLD': '士林', 'PCD': '新北', 'ILD': '宜蘭', 'KLD': '基隆', 'TYD': '桃園', 'SCD': '新竹',
              'MLD': '苗栗', 'TCD': '臺中', 'CHD': '彰化', 'NTD': '南投', 'ULD': '雲林', 'CYD': '嘉義', 'TND': '臺南',
              'KSD': '高雄', 'CTD': '橋頭', 'HLD': '花蓮', 'TTD': '臺東', 'PTD': '屏東', 'PHD': '澎湖', 'KMD': '金門', 'LCD': '連江'}
# 區域劃分參考國家發展委員會之區域定義
REGION = {**{c: '北部' for c in ['TPD', 'SLD', 'PCD', 'KLD', 'TYD', 'SCD', 'ILD']},
          **{c: '中部' for c in ['MLD', 'TCD', 'CHD', 'NTD', 'ULD']},
          **{c: '南部' for c in ['CYD', 'TND', 'KSD', 'CTD', 'PTD']},
          **{c: '東部' for c in ['HLD', 'TTD']},
          **{c: '離島' for c in ['PHD', 'KMD', 'LCD']}}

ITEM_CATS = [
    ('汽機車', r'(?:普通重型|輕型|大型重型)?機車(?!鑰匙|置物|車廂|座墊|坐墊|腳踏墊|後照鏡|車牌|椅墊|行李箱|上之|內之|上|行|龍頭|掛勾|前|後|左|右|旁)|自用小客車|自小客車|小貨車|汽車(?!內|上|音響|零件|鑰匙)'),
    ('自行車', r'腳踏車|自行車|單車|YouBike|微笑單車'),
    ('手機/3C', r'手機|行動電話|iPhone|筆記型電腦|平板|耳機|AirPods|行動電源|相機|充電器|電腦'),
    ('現金/錢包', r'現金|零錢|皮夾|錢包|紙鈔|捐款箱|功德箱|香油'),
    ('金屬/電纜', r'電纜|電線|延長線|銅|鐵|鋁|不鏽鋼|白鐵|水塔|人孔蓋|鋼'),
    ('農漁產品', r'盆栽|植栽|花卉|農作物|蔬菜|水果|芒果|釋迦|香蕉|稻|竹筍|蓮霧|鳳梨|西瓜|酪梨|檳榔|柚|魚|蝦|雞|鴨|蘭花'),
    ('酒類/食品', r'酒|啤酒|高粱|飲料|零食|餅乾|食品|便當|麵包|巧克力|泡麵|肉|蛋|奶粉'),
    ('衣物/包包/化妝品', r'衣|褲|鞋|襪|包包|背包|提袋|手提包|帽|化妝|保養|乳液|香水|精華'),
    ('工具/零件', r'工具|電鑽|鑽孔機|砂輪|切割機|鋸|扳手|零件|輪胎|機具|發電機|油'),
]

ECON_MAP = {**{k: '貧困' for k in ['貧寒', '清寒', '貧困', '貧窮', '拮据', '困頓', '困難', '窘迫', '不佳', '中低收入', '低收入']},
            '勉持': '勉持', **{k: '小康以上' for k in ['小康', '普通', '尚可', '中等', '良好', '富裕', '寬裕', '穩定']}}
ECON_PAT = '|'.join(sorted(ECON_MAP, key=len, reverse=True))

AMT = r'(?:新臺幣|新台幣|台幣|臺幣|NT\$)?(?:[（(]下同[)）])?(?:約|約為|共|計|合計)?(%s)\s*元' % NUM_RE


# 案件細節旗標只在「去掉主文、刑度與適用法條句子」的本文中找，避免用到判決結果本身（資料洩漏）
SENT_WORDS = re.compile(r'易科|易服|折算|處罰金|處拘役|處有期徒刑|緩刑|量處|諭知|宣告|沒收|追徵|第4[12]條|第74條|如主文')
PRIOR_THEFT2 = r'(?:前因|曾因|前有|前於)[^。]{0,40}竊盜|竊盜[^。]{0,25}(?:前科|前案|案件[^。]{0,10}(?:判|執行))'
DETAIL = {   # 欄位: 規則（12 個「案件細節」，使用者在預測時可以回答）
    'prior_exec':  r'執行完畢|入監執行|徒刑執行|假釋',
    'prior_merge': r'定應執行|應執行有期徒刑',
    'prior_other': r'(?:前因|曾因)[^。]{0,15}(?:公共危險|毒品|詐欺|傷害|侵占|妨害)',
    'continuous':  r'接續',
    'multi_items': r'如附表|附表所示|附表編號',
    'bare_hand':   r'徒手',
    'tool':        r'剪刀|鉗|螺絲起子|破壞剪|萬能鑰匙|鑰匙開啟|工具',
    'recycle':     r'回收|資源|廢棄|撿拾',
    'night':       r'凌晨|深夜|夜間|(?<!\d)[0-5]時[0-9]{0,2}分許',
    'residence':   r'住處|住宅|宿舍|房間|屋內',
    'parking':     r'停車場|路旁|路邊|騎樓',
    'drug':        r'毒品|施用',
}


def body_without_sentence(t, main_end):
    """主文之後的本文，刪除提到刑度、執行方式或適用條文的句子"""
    return '。'.join(x for x in t[main_end:].split('。') if not SENT_WORDS.search(x))


def split_main(t):
    """取出「主文」段落"""
    m = re.search(r'主\s*文', t)
    if not m:
        return None, t
    rest = t[m.end():]
    e = re.search(r'(犯罪事實及理由|事實及理由|犯\s*罪\s*事\s*實|事\s*實|理\s*由)', rest)
    main = rest[:e.start()] if e else rest[:600]
    return main, rest


def first_sentence_after(main, key='犯竊盜罪'):
    i = main.find(key)
    if i < 0:
        return ''
    seg = main[i:]
    j = seg.find('。')
    return seg[:j if j > 0 else 200]


def parse_sentence(seg):
    """從「犯竊盜罪，處……」解析刑種與刑度"""
    out = {'pen_type': None, 'prison_m': np.nan, 'detention_d': np.nan, 'fine': np.nan, 'conv_rate': np.nan}
    m = re.search(r'處有期徒刑(?:(%s)年)?(?:(%s)[個]?月)?' % (NUM_RE, NUM_RE), seg)
    if m and (m.group(1) or m.group(2)):
        y = cn2num(m.group(1)) if m.group(1) else 0
        mo = cn2num(m.group(2)) if m.group(2) else 0
        if y is not None and mo is not None:
            out['pen_type'] = '有期徒刑'; out['prison_m'] = y * 12 + mo
    m = re.search(r'處拘役(%s)日' % NUM_RE, seg)
    if m and out['pen_type'] is None:
        out['pen_type'] = '拘役'; out['detention_d'] = cn2num(m.group(1))
    m = re.search(r'處罰金(?:新臺幣|新台幣)?(%s)元' % NUM_RE, seg)
    if m and out['pen_type'] is None:
        out['pen_type'] = '罰金'; out['fine'] = cn2num(m.group(1))
    if out['pen_type'] is None and '免刑' in seg:
        out['pen_type'] = '免刑'
    m = re.search(r'以新臺幣(%s)元折算壹?一?日' % NUM_RE, seg)
    if m:
        out['conv_rate'] = cn2num(m.group(1))
    return out


# 金額抽取 ---------------------------------------------------------------
VALUE_KW = r'(?:約值|估值|值約|約價值|價值|價格|市價|市值|售價|定價|價額|總價|總值|價約|價共|價計|估值|價值合計|價值共計|價值總計|總計價值|共計價值|合計價值)'
TOTAL_KW = r'(?:合計|共計|總計|總價|總值|共值|總額)'
CASH_KW = r'(?:現金|現款|零錢|硬幣|紙鈔|鈔票|錢幣|新臺幣現金|款項|零用金|營業所得|香油錢|捐款)'
BAD_CTX = r'(?:罰金|折算|以下|易科|易服|賠償|和解|調解|變賣|典當|售得|賣得|販售|轉賣|代價|價金|報酬|獲利|借款|欠款|保釋|交保|擔保|薪資|月薪|工資|收入|債務|租金|貸款|保證金|罰鍰|稅|領得|提領|盜領|轉帳|匯款|分得|分贓)'


def extract_amount(t):
    """
    回傳 (金額, 方法)。
    1. 先找「合計/共計/總計 … X 元」等總額 → 取最大值
    2. 否則加總所有「價值 … X 元」「現金 … X 元」(相同數值去重，因判決本文與附件常重複引用)
    3. 否則用主文「犯罪所得新臺幣 X 元」
    """
    # 去掉附錄法條，避免「50萬元以下罰金」被當成金額
    t = re.sub(r'附錄[^附]{0,30}法條.*?(?=附件|附表|$)', '', t, flags=re.S)
    totals, items = [], []
    for m in re.finditer(r'(%s|%s|%s)[^。；，、元]{0,14}?%s' % (VALUE_KW, TOTAL_KW, CASH_KW, AMT), t):
        pre = t[max(0, m.start() - 12):m.start()] + m.group(0)
        if re.search(BAD_CTX, pre):
            continue
        v = cn2num(m.group(2))
        if v is None or v <= 0 or v > 5e7:
            continue
        if re.match(TOTAL_KW, m.group(1)) or re.search(TOTAL_KW, m.group(0)):
            totals.append(v)
        else:
            items.append(v)
    for m in re.finditer(r'(?:價值|價格)分別為?%s((?:[、及和與]%s)+)' % (AMT, AMT), t):
        for v in re.findall(r'(%s)元' % NUM_RE, m.group(0)):
            v = cn2num(v)
            if v: items.append(v)
    for m in re.finditer(r'(?:竊取|竊得|取走|拿取|內含|內有|裝有|放有)[^。；，]{0,18}?(?:新臺幣|新台幣)(?:[（(【]下同[)）】])?(%s)\s*元' % NUM_RE, t):
        pre = t[max(0, m.start() - 12):m.end()]
        if re.search(BAD_CTX, pre):
            continue
        v = cn2num(m.group(1))
        if v and 0 < v <= 5e7:
            items.append(v)
    for m in re.finditer(r'[，、。（(]共(?:計)?(?:新臺幣|新台幣)?(?:[（(]下同[)）])?(%s)元' % NUM_RE, t):
        pre = t[max(0, m.start() - 12):m.end()]
        if re.search(BAD_CTX, pre):
            continue
        v = cn2num(m.group(1))
        if v and 0 < v <= 5e7:
            totals.append(v)
    if totals:
        return max(totals + [sum(sorted(set(items)))] if items else totals), 'total'
    if items:
        return float(sum(sorted(set(items)))), 'items'
    main, _ = split_main(t)
    if main:
        m = re.search(r'犯罪所得(?:新臺幣|新台幣)(%s)元' % NUM_RE, main)
        if m:
            v = cn2num(m.group(1))
            if v:
                return v, 'main_gain'
    return np.nan, None


def parse_doc(court, d):
    t = re.sub(r'\s+', '', d['text'])  # 全文去除換行與空白（原文常在數字中間斷行，如 3,\r\n100元）
    jid = d['jid']
    parts = jid.split(',')
    rec = {'jid': jid, 'court': court, 'court_name': COURT_NAME.get(court), 'region': REGION.get(court),
           'case_word': parts[2] if len(parts) > 2 else '', 'date': parts[4] if len(parts) > 4 else '', 'text_len': len(t)}
    main, rest = split_main(t)
    rec['has_main'] = main is not None
    main = main or ''
    rec['main'] = main[:400]
    # ---- 篩選旗標 ----
    crimes = re.findall(r'犯[^，。；、]{0,25}?罪', main)
    rec['n_crimes'] = len(crimes)
    rec['n_theft'] = main.count('犯竊盜罪')
    rec['n_pen'] = len(re.findall(r'處(?:有期徒刑|拘役|罰金)', main))
    rec['flag_single'] = (len(crimes) == 1 and rec['n_theft'] == 1 and '又犯' not in main and '應執行' not in main and rec['n_pen'] == 1)
    rec['flag_joint_fine'] = bool(re.search(r'併科罰金', first_sentence_after(main)))
    rec['n_counts'] = len(re.findall(r'犯竊盜(?:未遂)?罪', main))
    rec['only_theft'] = all(('竊盜' in c_) and ('加重' not in c_) for c_ in crimes) if crimes else False
    ex = re.search(r'應執行(有期徒刑|拘役)(?:(%s)年)?(?:(%s)[個]?月)?(?:(%s)日)?([^。]*)' % (NUM_RE, NUM_RE, NUM_RE), main)
    rec['n_exec'] = main.count('應執行')
    rec['exec_type'] = ex.group(1) if ex else None
    rec['exec_m'] = ((cn2num(ex.group(2)) or 0) * 12 + (cn2num(ex.group(3)) or 0)) if ex and ex.group(1) == '有期徒刑' else np.nan
    rec['exec_yike'] = bool(ex and '易科罰金' in ex.group(5))
    rec['main_yike'] = '易科罰金' in first_sentence_after(main)
    rec['probation_any'] = '緩刑' in main
    # 緩刑附條件（刑法第74條第2項）
    mp = re.search(r'向公庫支付(?:新臺幣)?(%s)元' % NUM_RE, main)
    rec['prob_pay'] = cn2num(mp.group(1)) if mp else 0.0
    rec['prob_supervision'] = '保護管束' in main
    rec['prob_edu'] = '法治教育' in main
    rec['prob_service'] = '義務勞務' in main
    rec['prob_compensate'] = bool(re.search(r'緩刑[^。]*向(?:被害人|告訴人)[^。]{0,20}支付', main))
    # 加重竊盜：「犯加重竊盜罪」，或寫成「侵入住宅／攜帶兇器／結夥三人以上／毀越門窗…而犯竊盜罪」（刑法第321條各款）
    rec['flag_aggravated'] = ('加重竊盜' in main) or bool(re.search(r'(?:侵入|攜帶兇器|結夥|毀越|毀壞|踰越|安全設備|乘火災|乘水災|災害|車站|港埠|航空站|埠頭|住宅|門窗|牆垣)[^，。；]{0,14}?而犯竊盜罪', main))
    rec['flag_attempt'] = '未遂' in main
    rec['flag_acquit'] = bool(re.search(r'無罪|免訴|不受理|管轄錯誤', main))
    rec['flag_first_instance'] = not re.search(r'上|抗|聲|附民|重|再', rec['case_word'].replace('上訴', '上'))
    rec['flag_simple'] = '簡' in rec['case_word']
    # 適用舊法 (行為時法) 判斷：新舊法比較並適用修正前刑法第320條
    rec['flag_old_law'] = bool(re.search(r'修正前(?:中華民國)?刑法第\s*320\s*條|修正前之(?:中華民國)?刑法第\s*320|108年5月29日修正(?:公布)?前', t)
                               or re.search(r'新舊法[^。]{0,120}第\s*320\s*條|第\s*320\s*條[^。]{0,120}新舊法', t))
    # ---- 刑度 ----
    rec.update(parse_sentence(first_sentence_after(main)))
    rec['probation'] = bool(re.search(r'緩刑', main))
    rec['recid_main'] = '累犯' in first_sentence_after(main)
    # ---- 情狀變數（全文關鍵字） ----
    pos = bool(re.search(r'為累犯|構成累犯|係屬?累犯|屬累犯|論以累犯|累犯要件|累犯之要件|依累犯|累犯規定|累犯關係', t))
    neg = bool(re.search(r'不構成累犯|非累犯|不符(?:合)?累犯|未構成累犯|不成立累犯|不能論以累犯|不認為被告構成累犯|累犯[^。]{0,15}云云'
                         r'|累犯[^。]{0,60}(?:不予|毋庸|無庸|不另)(?:審酌|調查|論以|贅述)|(?:未|並未|無)(?:具體)?(?:主張|指出|舉證)[^。]{0,30}累犯', t))
    rec['recidivist'] = rec['recid_main'] or (pos and not neg)
    rec['recid_enhanced'] = bool(re.search(r'依刑法第47條第1項(?:規定)?(?:,|，)?加重其刑|加重其(?:法定最輕本)?刑', t)) and not bool(re.search(r'不予加重|毋庸加重|無加重其刑之必要|不加重', t))
    rec['prior_theft'] = bool(re.search(r'(?:竊盜|財產犯罪)[^。；]{0,10}(?:前科|紀錄|素行)|(?:多次|數次|多件|數件|屢次|迭次)[^。；]{0,8}(?:竊盜|前科)', t))
    rec['clean_record'] = bool(re.search(r'無(?:任何)?(?:犯罪)?前科|未曾(?:因故意犯罪)?受|素行(?:尚屬)?良好|素行尚可', t))
    rec['settled'] = bool(re.search(r'(?<![未尚無])(?:達成和解|成立和解|調解成立|和解成立|已和解|已賠償|賠償完畢|已與[^。]{0,15}和解|當庭賠償|全額賠償|全數賠償|給付完畢|已於[^。]{0,12}賠償)', t)) and not bool(re.search(r'未(?:能|與)?[^。]{0,15}(?:達成)?和解|未賠償|迄未賠償', t))
    rec['returned'] = bool(re.search(r'發還|領回|歸還|返還', t))
    rec['confess'] = bool(re.search(r'坦承|自白|認罪|供承不諱|坦白承認|供認不諱|承認犯行|均承認', t))
    rec['joint'] = '共同犯' in main
    rec['foreigner'] = bool(re.search(r'驅逐出境|外國人', t))
    rec['disability'] = bool(re.search(r'身心障礙|精神障礙|心智缺陷|第19條第2項', t))
    rec['elderly'] = bool(re.search(r'年(?:逾|屆)[6-9七八九]\d?|高齡', t))
    rec['supermarket'] = bool(re.search(r'超商|便利商店|超市|賣場|全聯|量販|商店', t))
    rec['vehicle'] = bool(re.search(r'機車|腳踏車|自行車|汽車|電動車', t))
    rec['cash'] = bool(re.search(r'現金|零錢|皮夾|錢包', t))
    # ---- 法官：匿名代碼（匿名版）與姓名（實名版） ----
    jm = re.findall(r'法官([\u4e00-\u9fff]{2,4}?)(?=以上|上正本|上列正本|本件正本|正本|上為正本)', t)
    rec['judge_id'] = (court + '-' + hashlib.sha1((court + jm[-1]).encode()).hexdigest()[:8]) if jm else None
    rec['judge_name'] = jm[-1] if jm else None  # 僅供實名版使用
    # ---- 竊取標的分類（看「竊取」後 60 字） ----
    win = ''.join(t[m.end():m.end() + 60] for m in re.finditer(r'竊取|竊得|行竊', t)
                  if not re.match(r'(?:他人|財物|之財物|之物|物品|財物價值|如附|動產|之動產|行為|得手|犯意)', t[m.end():m.end() + 4]))
    win = re.sub(r'(?:騎乘|駕駛|搭乘|騎|開|乘坐|停放[^，。]{0,10}旁)[^，。、]{0,25}?(?:機車|汽車|自用小客車|自小客車|小貨車|腳踏車|自行車)', '', win)
    rec['item_cat'] = '其他'
    for cat, pat in ITEM_CATS:          # 依優先順序比對
        if re.search(pat, win):
            rec['item_cat'] = cat; break
    # ---- 經濟狀況（量刑理由中的「家庭經濟狀況」）與就業 ----
    rec['econ'] = '未載明'
    for m in re.finditer(r'經濟', t):
        w = t[max(0, m.start() - 4):m.end() + 4]
        if re.search(r'經濟部|訴訟經濟|經濟犯罪|經濟秩序|經濟活動|經濟上', w):
            continue
        after = re.match(r'(?:生活)?(?:狀況|情形|狀態|條件)?(?:為|係|屬|尚屬|仍屬|僅|則)?(?:%s)' % ECON_PAT, t[m.end():m.end() + 12])
        before = re.search(r'(%s)(?:之|的)(?:家庭)?(?:生活)?$' % ECON_PAT, t[max(0, m.start() - 10):m.start()])
        lv = re.search(ECON_PAT, after.group(0)) if after else (before if before else None)
        if lv:
            rec['econ'] = ECON_MAP[lv.group(1) if lv.re.groups else lv.group(0)]; break
    rec['unemployed'] = bool(re.search(r'無業|待業|失業|目前無工作|現無工作|無固定工作', t))
    # ---- 案件細節（只看去掉刑度句子的本文） ----
    mm = re.search(r'主\s*文', t)
    body = body_without_sentence(t, mm.end() if mm else 0)
    rec['prior_theft'] = rec['prior_theft'] or bool(re.search(PRIOR_THEFT2, body))   # 補抓「前有18次因竊盜」等寫法
    for k, pat in DETAIL.items():
        rec[k] = bool(re.search(pat, body))
    # ---- 金額 ----
    amt, how = extract_amount(t)
    rec['amount'] = amt; rec['amount_src'] = how
    # 給文字模型用：犯罪事實片段（不含姓名的前段雜訊，保留 600 字）
    k = t.find('犯罪事實一')
    k = k if k >= 0 else max(t.find('犯罪事實'), 0)
    facts = t[k:k + 600]
    rec['facts'] = facts
    return rec


def parse_file(fn):
    d = json.load(open(fn, encoding='utf-8'))
    rows = []
    for x in d['docs']:
        if 'text' in x and x['text']:
            r = parse_doc(d['court'], x)
            r['N_stratum'] = d['N']
            rows.append(r)
    return rows


if __name__ == '__main__':
    files = sorted(glob.glob(os.path.join(ROOT, 'data', 'raw', '*.json')))
    with ProcessPoolExecutor(4) as ex:
        rows = [r for rs in ex.map(parse_file, files, chunksize=8) for r in rs]
    df = pd.DataFrame(rows)
    df['date'] = pd.to_datetime(df['date'], format='%Y%m%d', errors='coerce')
    os.makedirs(os.path.join(ROOT, 'data', 'processed'), exist_ok=True)
    df.to_parquet(os.path.join(ROOT, 'data', 'processed', 'parsed.parquet'))
    print(df.shape)
