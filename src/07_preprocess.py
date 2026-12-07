"""07_preprocess.py — 前處理說明用圖表：log 轉換前後、各院金額缺失率、資料切分分布、處理前後範例"""
import os, json, re, glob
import numpy as np
import pandas as pd
from plotstyle import *

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output')
P = {}
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
parsed = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'parsed.parquet'))

# ---- 圖：log 轉換前後 ----
fig, axes = plt.subplots(2, 2, figsize=(12, 7.5))
ax = axes[0, 0]; ax.hist(df.amount.clip(upper=df.amount.quantile(.98)), bins=60, color=GRAY, edgecolor='white', lw=.4)
ax.set_title('轉換前：竊取金額（元）'); ax.set_ylabel('判決數'); ax.text(.97, .9, f'偏態係數 = {df.amount.skew():.1f}', transform=ax.transAxes, ha='right')
ax = axes[0, 1]; ax.hist(df.log_amount, bins=60, color=SERIES[0], edgecolor='white', lw=.4)
ax.set_title('轉換後：log10(金額)'); ax.text(.97, .9, f'偏態係數 = {df.log_amount.skew():.2f}', transform=ax.transAxes, ha='right')
ax = axes[1, 0]; ax.hist(df.sent_days.clip(upper=df.sent_days.quantile(.98)), bins=60, color=GRAY, edgecolor='white', lw=.4)
ax.set_title('轉換前：刑度（日）'); ax.set_ylabel('判決數'); ax.text(.97, .9, f'偏態係數 = {df.sent_days.skew():.1f}', transform=ax.transAxes, ha='right')
ax = axes[1, 1]; ax.hist(df.log_sent, bins=60, color=SERIES[1], edgecolor='white', lw=.4)
ax.set_title('轉換後：log(1 + 刑度日數)'); ax.text(.97, .9, f'偏態係數 = {df.log_sent.skew():.2f}', transform=ax.transAxes, ha='right')
for a in axes.flat: a.grid(axis='x', visible=False)
fig.suptitle('對數轉換讓嚴重右偏的分布接近對稱（上圖截斷於 98 百分位以利閱讀）', fontsize=12.5, fontweight='bold')
save(fig, 'fig26_log_transform.png')
P['skew'] = {'amount': float(df.amount.skew()), 'log_amount': float(df.log_amount.skew()), 'sent': float(df.sent_days.skew()), 'log_sent': float(df.log_sent.skew())}

# ---- 各院「金額可抽取率」：檢查缺失是否集中在特定法院（選樣偏誤） ----
base = parsed[parsed.flag_first_instance & parsed.flag_single & ~parsed.flag_attempt & ~parsed.flag_acquit & ~parsed.flag_aggravated &
              (parsed.date >= '2019-05-31') & ~parsed.flag_old_law & parsed.pen_type.isin(['有期徒刑', '拘役', '罰金'])].copy()
base['has_amt'] = base.amount.notna() & (base.amount > 0)
miss = base.groupby('court_name').agg(n=('has_amt', 'size'), rate=('has_amt', 'mean')).sort_values('rate')
miss = miss[miss.n >= 50]
P['amount_rate_overall'] = float(base.has_amt.mean())
P['amount_rate_by_court'] = miss.round(4).to_dict('index')
P['missing_by_item'] = base.groupby('item_cat').has_amt.mean().round(4).to_dict()
P['missing_pen'] = {k: float(v) for k, v in base.groupby('pen_type').has_amt.mean().items()}
P['missing_sent_mean'] = {'有金額': float(base[base.has_amt].pipe(lambda d: d.pen_type.map({'有期徒刑': 1, '拘役': 0, '罰金': 0}).mean())),
                          '無金額': float(base[~base.has_amt].pipe(lambda d: d.pen_type.map({'有期徒刑': 1, '拘役': 0, '罰金': 0}).mean()))}
fig, axes = plt.subplots(1, 2, figsize=(13, 5.6), gridspec_kw={'width_ratios': [1.2, 1]})
ax = axes[0]; yy = np.arange(len(miss))
ax.barh(yy, miss.rate * 100, color=SERIES[0], height=.62)
ax.axvline(base.has_amt.mean() * 100, color=SERIES[1], ls='--', lw=1.5); ax.text(base.has_amt.mean() * 100 + .5, len(miss) - .5, f'全體 {base.has_amt.mean():.0%}', color=TEXT, fontsize=9)
for y_, v in zip(yy, miss.rate): ax.text(v * 100 + .5, y_, f'{v:.0%}', va='center', fontsize=8.5)
ax.set_yticks(yy); ax.set_yticklabels(miss.index + '地院'); ax.set_xlim(0, 100); ax.grid(axis='y', visible=False)
ax.set_xlabel('判決中可抽取到竊取金額的比例（%）'); ax.set_title('各地院判決「金額可抽取率」', fontsize=11.5)
ax = axes[1]
mi = base.groupby('item_cat').has_amt.mean().sort_values(); yy = np.arange(len(mi))
ax.barh(yy, mi * 100, color=SERIES[2], height=.62)
for y_, v in zip(yy, mi): ax.text(v * 100 + .5, y_, f'{v:.0%}', va='center', fontsize=8.5)
ax.set_yticks(yy); ax.set_yticklabels(mi.index); ax.set_xlim(0, 100); ax.grid(axis='y', visible=False)
ax.set_xlabel('金額可抽取比例（%）'); ax.set_title('依竊取標的', fontsize=11.5)
save(fig, 'fig27_missing_amount.png')

# ---- 訓練 / 驗證 / 測試 分布 ----
rng = np.random.default_rng(42); perm = rng.permutation(len(df))
n_tr, n_va = int(.7 * len(df)), int(.15 * len(df))
sp = pd.Series('訓練集', index=df.index); sp.iloc[perm[n_tr:n_tr + n_va]] = '驗證集'; sp.iloc[perm[n_tr + n_va:]] = '測試集'
st = df.assign(split=sp).groupby('split').agg(n=('jid', 'size'), fine=('pen_class', lambda s: (s == 0).mean()), det=('pen_class', lambda s: (s == 1).mean()),
                                            prison=('pen_class', lambda s: (s == 2).mean()), amount=('amount', 'median'), sent=('sent_days', 'mean'),
                                            recid=('recidivist', 'mean')).reindex(['訓練集', '驗證集', '測試集'])
P['split_table'] = st.round(4).to_dict('index')

# ---- 處理前後範例：選一筆欄位完整的判決，去識別化 ----
cand = df[(df.amount_src == 'items') & df.pen_type.eq('拘役') & df.settled.eq(False) & df.text_len.between(1500, 3500)]
row = cand.sample(1, random_state=11).iloc[0]
raw = None
for f in glob.glob(os.path.join(ROOT, 'data', 'raw', f'{row.court}_*.json')):
    for d in json.load(open(f, encoding='utf-8'))['docs']:
        if d['jid'] == row.jid: raw = d['text']; break
    if raw: break
t = re.sub(r'\s+', '', raw)
CJ = '[一-鿿]'
NEXT = r'(?=於|所|之|即|指|供|坦|、|，|。|（|\(|及|與|在|發|訴|領|報|管|經|停|放|陳|證)'
names = set()
for pat in [r'(?:被告|告訴人|被害人|證人|聲請人|法官|檢察官|書記官)(' + CJ + '{2,3}?)' + NEXT,
            r'(?:竊取|竊得|由|向|將)(' + CJ + '{2,3}?)(?=所有|所管|所經營|管領|經營|放置|停放|之)']:
    names.update(m.group(1) for m in re.finditer(pat, t))
STOP = {'即告', '即被', '即證', '意圖', '警詢', '偵查', '上開', '犯罪', '竊盜', '本院', '他人', '店內', '現場', '機車', '財物', '徒手', '告訴', '其所', '置於', '前揭'}
names = {n for n in names if n not in STOP and not any(w in n for w in STOP)}
def deid(s):
    # 依角色詞（被告、告訴人、被害人…）與「竊取XXX所有」等句型建立人名清單，全文替換為○○○
    for nm in sorted(names, key=len, reverse=True):
        s = s.replace(nm, '○○○')
    return s
m_main = re.search(r'主文(.{0,160}?)(?:犯罪事實|事實及理由|事實|理由)', t)
main_txt = m_main.group(1) if m_main else ''
name = re.match(r'([一-鿿A-Za-z]{2,30}?)(?:共同)?犯竊盜罪', main_txt)
if name: main_txt = main_txt.replace(name.group(1), '○○○'); t = t.replace(name.group(1), '○○○')
k = t.find('犯罪事實一'); k = k if k >= 0 else t.find('犯罪事實')
fact = deid(t[k:k + 230])
P['example'] = {'jid_masked': ','.join(row.jid.split(',')[:3]) + ',***', 'court': row.court_name + '地院', 'date': str(row.date.date()),
                'main': deid(main_txt)[:150], 'fact': fact, 'amount': float(row.amount), 'amount_src': row.amount_src, 'pen_type': row.pen_type,
                'sent_days': float(row.sent_days), 'log_sent': float(row.log_sent), 'log_amount': float(row.log_amount), 'item_cat': row.item_cat,
                'flags': {c: bool(row[c]) for c in ['recidivist', 'prior_theft', 'settled', 'returned', 'confess', 'flag_simple', 'supermarket']},
                'case_word': row.case_word}
# ---- 易科罰金、易服勞役、併科罰金 ----
def first_seg(m):
    i = m.find('犯竊盜罪'); seg = m[i:]; j = seg.find('。'); return seg[:j if j > 0 else 200]
single = parsed[parsed.flag_single & parsed.flag_first_instance & ~parsed.flag_attempt & ~parsed.flag_acquit]
seg = single.main.fillna('').map(first_seg)
ek = seg.str.extract(r'如易科罰金，以新臺幣(\S{1,4})元折算')[0].dropna()
ef = seg.str.extract(r'如易服勞役，以新臺幣(\S{1,4})元折算')[0].dropna()
norm = lambda s: s.map(lambda v: '1,000 元' if v in ('壹仟', '1千', '一千', '1仟', '1000', '壹千', '1,000') else ('2,000 元' if v in ('貳仟', '2千', '二千', '2000', '2,000') else ('3,000 元' if v in ('參仟', '叁仟', '3千', '三千', '3000', '3,000') else '其他')))
pr_ = df[df.pen_type == '有期徒刑']
P['conv'] = {'n_single': int(len(single)), 'yike_n': int(len(ek)), 'yike_rate': norm(ek).value_counts().to_dict(), 'yifu_n': int(len(ef)), 'yifu_rate': norm(ef).value_counts().to_dict(),
             'joint_fine': int(single.flag_joint_fine.sum()), 'prison_n': int(len(pr_)), 'prison_over6': int((pr_.prison_m > 6).sum()),
             'detention_n': int((df.pen_type == '拘役').sum()), 'fine_n': int((df.pen_type == '罰金').sum())}
json.dump(P, open(os.path.join(OUT, 'preprocess.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(P['example'], ensure_ascii=False, indent=1)); print(P['skew'], P['amount_rate_overall'])
