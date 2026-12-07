"""
04b_extra.py — 延伸分析：
  A. 偷同樣金額，各地院判多重？（金額區間×法院、交互作用模型的固定金額預測）
  B. 量刑速查表：偷 X 元、初犯/累犯，大概判多久
  C. 小額竊盜（<100元）也會判徒刑嗎？
  D. 哪些情狀影響刑度（累犯、和解、發還…）— 迴歸係數換算成 %
  E. 偷什麼東西？各類標的之金額與刑度
  F. 各法院的「量刑風格」：罰金派 vs 徒刑派、緩刑比例
  G. 法官差異 vs 法院差異（法官以匿名代碼處理）
  H. 年度趨勢：金額、案件量（依區域）、標的組成
"""
import os, json
import numpy as np
import pandas as pd
import statsmodels.formula.api as smf
from scipy import stats
from plotstyle import *
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.lines import Line2D

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output')
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet'))
BIN = ['recidivist', 'recid_enhanced', 'prior_theft', 'clean_record', 'settled', 'returned', 'confess', 'joint',
       'foreigner', 'disability', 'elderly', 'supermarket', 'vehicle', 'cash', 'flag_simple', 'unemployed']
for c in BIN: df[c] = df[c].astype(int)
df['name'] = df.court_name + '地院'
E = {}
CTRL = ' + '.join(['log_amount', 'I(log_amount**2)'] + BIN) + ' + C(econ, Treatment("未載明")) + C(amount_src) + C(year)'
fe = pd.read_csv(os.path.join(OUT, 'court_effects.csv'), index_col=0)
big = df.court.value_counts()
big = big[big >= 100].index  # 樣本至少 100 筆的法院才做細部比較

# ======================= A. 偷同樣金額 =======================
abins = [0, 300, 1000, 3000, 10000, 30000, np.inf]
alab = ['300元以下', '300–1千', '1千–3千', '3千–1萬', '1萬–3萬', '3萬以上']
df['abin'] = pd.cut(df.amount, abins, labels=alab, right=False)
tab = df[df.court.isin(big)].groupby(['court', 'abin'], observed=True).agg(mean=('sent_days', 'mean'), median=('sent_days', 'median'), n=('jid', 'size'),
                                                                           prison=('pen_class', lambda s: (s == 2).mean())).reset_index()
tab.to_csv(os.path.join(OUT, 'same_amount_court_table.csv'), index=False, encoding='utf-8-sig')
kw = {}
for b in alab:
    s = df[(df.abin == b) & df.court.isin(big)]
    gs = [g.sent_days.values for _, g in s.groupby('court') if len(g) >= 10]
    if len(gs) > 2:
        h, p = stats.kruskal(*gs); kw[b] = {'H': float(h), 'p': float(p), 'n': int(len(s)), 'k': len(gs)}
E['kw_by_amount_bin'] = kw
piv = tab.pivot(index='court', columns='abin', values='mean').reindex(columns=alab)
npiv = tab.pivot(index='court', columns='abin', values='n').reindex(columns=alab)
piv = piv.where(npiv >= 15)
order = piv.mean(1).sort_values().index
piv = piv.reindex(order); npiv = npiv.reindex(order)
nm = df.drop_duplicates('court').set_index('court')
E['same_amount_spread'] = {b: {'min': float(piv[b].min()), 'max': float(piv[b].max()), 'min_court': nm.court_name[piv[b].idxmin()],
                               'max_court': nm.court_name[piv[b].idxmax()], 'ratio': float(piv[b].max() / piv[b].min())} for b in alab if piv[b].notna().sum() > 2}
fig, ax = plt.subplots(figsize=(10, 0.42 * len(piv) + 2))
# 每一欄各自標準化顏色（同金額之內比較），數字為平均刑度（日）
colnorm = (piv - piv.min()) / (piv.max() - piv.min())
cmap = LinearSegmentedColormap.from_list('seq', ['#f4f9ff'] + BLUE_RAMP)
ax.imshow(colnorm.values, cmap=cmap, aspect='auto', vmin=0, vmax=1)
for i in range(piv.shape[0]):
    for j in range(piv.shape[1]):
        v = piv.values[i, j]; cn = colnorm.values[i, j]
        ax.text(j, i, '—' if np.isnan(v) else f'{v:.0f}', ha='center', va='center', fontsize=9.5, color='white' if (not np.isnan(cn) and cn > .6) else TEXT)
ax.set_xticks(range(len(alab))); ax.set_xticklabels([f'{b}\n(KW p={kw[b]["p"]:.1e})' if b in kw else b for b in alab], fontsize=9)
ax.set_yticks(range(len(piv))); ax.set_yticklabels(nm.court_name.reindex(piv.index) + '地院'); ax.grid(False)
ax.set_title('偷同樣金額，各地院平均判幾天？（數字=平均刑度(日)；顏色在同一欄內比較，越深越重）', fontsize=11.5)
ax.set_xlabel('竊取金額區間（括號內為該區間各院差異之 Kruskal-Wallis 檢定 p 值）')
save(fig, 'fig14_same_amount_heatmap.png')

# 交互作用模型：每個法院有自己的截距與「金額斜率」
ctrl_no_amt = ' + '.join(BIN) + ' + C(econ, Treatment("未載明")) + C(amount_src) + C(year)'
sub = df[df.court.isin(big)].copy()
mi = smf.ols(f'log_sent ~ 0 + C(court) + C(court):log_amount + I(log_amount**2) + {ctrl_no_amt}', data=sub).fit(cov_type='HC1')
# 典型案件：二元變數取樣本平均（=「平均案件」）、金額來源=items、年度=2024
prof = {c: float(sub[c].mean()) for c in BIN}
amts = [1000, 10000, 50000]
rows = []
for c in big:
    for a in amts:
        d = pd.DataFrame([{**prof, 'court': c, 'log_amount': np.log10(a), 'amount_src': 'items', 'econ': '未載明', 'year': 2024}])
        pr = mi.get_prediction(d).summary_frame(alpha=0.05)
        rows.append({'court': c, 'amount': a, 'pred': float(np.expm1(pr['mean'].iloc[0])), 'lo': float(np.expm1(pr['mean_ci_lower'].iloc[0])), 'hi': float(np.expm1(pr['mean_ci_upper'].iloc[0]))})
fx = pd.DataFrame(rows)
fx.to_csv(os.path.join(OUT, 'fixed_amount_pred.csv'), index=False, encoding='utf-8-sig')
slope = {c: float(mi.params[f'C(court)[{c}]:log_amount']) for c in big}
E['court_amount_slope'] = {nm.court_name[c]: v for c, v in slope.items()}
mi0 = smf.ols(f'log_sent ~ 0 + C(court) + log_amount + I(log_amount**2) + {ctrl_no_amt}', data=sub).fit()
mi1 = smf.ols(f'log_sent ~ 0 + C(court) + C(court):log_amount + I(log_amount**2) + {ctrl_no_amt}', data=sub).fit()
import statsmodels.api as sm
an = sm.stats.anova_lm(mi0, mi1)
E['slope_heterogeneity_F'] = float(an.F.iloc[1]); E['slope_heterogeneity_p'] = float(an['Pr(>F)'].iloc[1])
o = fx[fx.amount == 10000].sort_values('pred').court.tolist()
E['fixed_amount_pred'] = {nm.court_name[c]: {int(a): round(float(fx[(fx.court == c) & (fx.amount == a)].pred.iloc[0]), 1) for a in amts} for c in o}
fig, ax = plt.subplots(figsize=(10, 0.42 * len(o) + 2))
cols = {1000: SERIES[2], 10000: SERIES[0], 50000: SERIES[1]}
for k, c in enumerate(o):
    s = fx[fx.court == c]
    ax.plot([s.pred.min(), s.pred.max()], [k, k], color='#d9d9d9', lw=2, zorder=1)
    for _, r in s.iterrows():
        ax.plot([r.lo, r.hi], [k + (r.amount == 1000) * 0.18 - (r.amount == 50000) * 0.18] * 2, color=cols[r.amount], lw=1.2, alpha=0.5)
        ax.plot(r.pred, k + (r.amount == 1000) * 0.18 - (r.amount == 50000) * 0.18, 'o', color=cols[r.amount], ms=8, mec='white', mew=1.3, zorder=3)
    for a in amts:
        v = s[s.amount == a].pred.iloc[0]
        ax.text(v, k + 0.36, f'{v:.0f}', ha='center', fontsize=7.5, color='#555555')
ax.set_yticks(range(len(o))); ax.set_yticklabels(nm.court_name.reindex(o) + '地院'); ax.grid(axis='y', visible=False)
ax.legend(handles=[Line2D([], [], marker='o', color=cols[a], lw=0, ms=8, label=f'偷 {a:,} 元') for a in amts], loc='lower right')
ax.set_xlabel('預測刑度（日，95% 信賴區間）'); ax.set_xscale('log'); ax.set_xticks([5, 10, 20, 30, 50, 100]); ax.set_xticklabels([5, 10, 20, 30, 50, 100])
ax.set_title('同樣的「平均案件」只改變金額與法院：各地院預測刑度', fontsize=12)
save(fig, 'fig15_fixed_amount_by_court.png')

# ======================= B. 量刑速查表 =======================
qb = pd.cut(df.amount, [0, 100, 500, 1000, 5000, 10000, 50000, np.inf], right=False,
            labels=['<100', '100–500', '500–1千', '1千–5千', '5千–1萬', '1萬–5萬', '≥5萬'])
qt = df.assign(qb=qb, 身分=np.where(df.recidivist == 1, '累犯', '非累犯')).groupby(['qb', '身分'], observed=True).agg(
    n=('jid', 'size'), median_days=('sent_days', 'median'), fine=('pen_class', lambda s: (s == 0).mean()),
    detention=('pen_class', lambda s: (s == 1).mean()), prison=('pen_class', lambda s: (s == 2).mean())).reset_index()
qt.to_csv(os.path.join(OUT, 'quick_table.csv'), index=False, encoding='utf-8-sig')
E['quick_table'] = qt.round(4).astype({'qb': str}).to_dict('records')
fig, axes = plt.subplots(1, 2, figsize=(13, 4.6), sharey=True)
for ax, who in zip(axes, ['非累犯', '累犯']):
    s = qt[qt['身分'] == who]
    x = np.arange(len(s)); b = np.zeros(len(s))
    for k, lab in [('fine', '罰金'), ('detention', '拘役'), ('prison', '有期徒刑')]:
        ax.bar(x, s[k], bottom=b, color=PEN_COLORS[lab], width=0.72, label=lab, edgecolor='white', linewidth=2)
        for xi, bb, v in zip(x, b, s[k]):
            if v > .08: ax.text(xi, bb + v / 2, f'{v:.0%}', ha='center', va='center', fontsize=8.5, color=TEXT if lab == '罰金' else 'white')
        b += s[k].values
    for xi, md, n in zip(x, s.median_days, s.n): ax.text(xi, 1.02, f'中位 {md:.0f}日\nn={n:,}', ha='center', va='bottom', fontsize=8)
    ax.set_xticks(x); ax.set_xticklabels(s.qb.astype(str)); ax.set_ylim(0, 1.17); ax.grid(False)
    ax.set_title(f'{who}', pad=8); ax.set_xlabel('竊取金額（元）')
axes[0].yaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f'{v:.0%}' if v <= 1 else ''))
axes[0].legend(ncol=3, loc='lower left', bbox_to_anchor=(0, -0.32))
fig.suptitle('量刑速查：偷多少錢、是不是累犯，通常判什麼？', fontsize=13, fontweight='bold', y=1.03)
save(fig, 'fig16_quick_table.png')

# ======================= C. 小額竊盜 =======================
small = df[df.amount < 100]
E['small'] = {'n': int(len(small)), 'share_of_all': float(len(small) / len(df)),
              'pen_share': small.pen_type.value_counts(normalize=True).round(4).to_dict(),
              'prison_rate_recid': float((small[small.recidivist == 1].pen_class == 2).mean()),
              'prison_rate_nonrecid': float((small[small.recidivist == 0].pen_class == 2).mean()),
              'n_recid': int((small.recidivist == 1).sum()), 'median_amount': float(small.amount.median()),
              'max_prison_m': float(small.prison_m.max()) if small.prison_m.notna().any() else None,
              'item_cat': small.item_cat.value_counts(normalize=True).round(3).head(5).to_dict()}

# ======================= D. 情狀因素效果 =======================
m = smf.ols(f'log_sent ~ {CTRL} + C(court)', data=df).fit(cov_type='HC1')
LAB = {'recidivist': '累犯（判決提及）', 'recid_enhanced': '依累犯加重其刑', 'prior_theft': '有竊盜前科', 'clean_record': '素行良好/無前科',
       'settled': '已和解/賠償', 'returned': '贓物已發還', 'confess': '坦承犯行', 'joint': '共同犯罪', 'foreigner': '外國籍被告',
       'disability': '身心障礙/精神狀況', 'elderly': '高齡被告', 'supermarket': '在商店/超商行竊', 'vehicle': '涉及交通工具',
       'cash': '竊取現金/錢包', 'flag_simple': '簡易判決程序', 'unemployed': '無業'}
eff = pd.DataFrame({'b': m.params[BIN], 'se': m.bse[BIN], 'p': m.pvalues[BIN]})
eff['pct'] = np.expm1(eff.b) * 100; eff['lo'] = np.expm1(eff.b - 1.96 * eff.se) * 100; eff['hi'] = np.expm1(eff.b + 1.96 * eff.se) * 100
eff['label'] = eff.index.map(LAB); eff = eff.sort_values('pct')
E['factor_effects'] = eff.round(4).to_dict('index')
E['amount_10x_pct'] = float(np.expm1(m.params['log_amount'] + 2 * m.params['I(log_amount ** 2)'] * np.log10(df.amount.median())) * 100)
fig, ax = plt.subplots(figsize=(9, 6))
ax.axvline(0, color=GRAY, lw=1)
for k, (i, r) in enumerate(eff.iterrows()):
    c = SERIES[1] if r.pct > 0 else SERIES[0]
    ax.plot([r.lo, r.hi], [k, k], color=c, lw=2, solid_capstyle='round'); ax.plot(r.pct, k, 'o', color=c, ms=8, mec='white', mew=1.5)
    ax.text(r.hi + 1.5 if r.pct > 0 else r.lo - 1.5, k, f'{r.pct:+.0f}%' + ('' if r.p < .05 else '（不顯著）'), va='center', ha='left' if r.pct > 0 else 'right', fontsize=9)
ax.set_yticks(range(len(eff))); ax.set_yticklabels(eff.label); ax.grid(axis='y', visible=False)
lo_, hi_ = eff.lo.min(), eff.hi.max(); ax.set_xlim(lo_ - 25, hi_ + 25)
ax.set_xlabel('對刑度的影響（%，控制金額、法院、年度與其他因素；橫線=95% CI）')
ax.set_title('哪些情狀讓刑度變重（橘）或變輕（藍）？')
save(fig, 'fig17_factor_effects.png')

# ======================= E. 偷什麼東西 =======================
ic = df.groupby('item_cat').agg(n=('jid', 'size'), amount=('amount', 'median'), days=('sent_days', 'median'), mean_days=('sent_days', 'mean'),
                                 prison=('pen_class', lambda s: (s == 2).mean()), recid=('recidivist', 'mean')).sort_values('n', ascending=False)
mi2 = smf.ols(f'log_sent ~ {CTRL} + C(court) + C(item_cat, Treatment("其他"))', data=df).fit(cov_type='HC1')
ic['adj_pct'] = [float(np.expm1(mi2.params.get(f'C(item_cat, Treatment("其他"))[T.{c}]', 0)) * 100) for c in ic.index]
E['item_table'] = ic.round(3).to_dict('index')
fig, axes = plt.subplots(1, 3, figsize=(15, 4.8), sharey=True)
ic2 = ic.sort_values('n'); yy = np.arange(len(ic2))
axes[0].barh(yy, ic2.n, color=SERIES[0], height=0.62)
for y_, v in zip(yy, ic2.n): axes[0].text(v, y_, f' {v:,} ({v / len(df):.0%})', va='center', fontsize=8.5)
axes[0].set_title('案件數'); axes[0].set_xlim(0, ic2.n.max() * 1.35)
axes[1].barh(yy, ic2.amount, color=SERIES[2], height=0.62)
for y_, v in zip(yy, ic2.amount): axes[1].text(v, y_, f' {v:,.0f}元', va='center', fontsize=8.5)
axes[1].set_title('金額中位數（元）'); axes[1].set_xlim(0, ic2.amount.max() * 1.4)
axes[2].axvline(0, color=GRAY, lw=1)
axes[2].barh(yy, ic2.adj_pct, color=[SERIES[1] if v > 0 else SERIES[0] for v in ic2.adj_pct], height=0.62)
for y_, v in zip(yy, ic2.adj_pct): axes[2].text(v + (1 if v >= 0 else -1), y_, f'{v:+.0f}%', va='center', ha='left' if v >= 0 else 'right', fontsize=8.5)
axes[2].set_title('控制金額等因素後的刑度差異\n（相對「其他」類）', fontsize=11); lim = np.abs(ic2.adj_pct).max() * 1.5; axes[2].set_xlim(-lim, lim)
axes[0].set_yticks(yy); axes[0].set_yticklabels(ic2.index)
for a in axes: a.grid(axis='y', visible=False)
fig.suptitle('偷什麼東西？各類竊取標的之比較', fontsize=13, fontweight='bold', y=1.04)
save(fig, 'fig18_items.png')

# ======================= F. 法院量刑風格 =======================
st = df.groupby('court').agg(n=('jid', 'size'), fine=('pen_class', lambda s: (s == 0).mean()), prison=('pen_class', lambda s: (s == 2).mean()),
                              probation=('probation', 'mean'), simple=('flag_simple', 'mean'), amount=('amount', 'median'),
                              recid=('recidivist', 'mean'), settled=('settled', 'mean')).join(nm[['court_name', 'region']])
st = st[st.n >= 30]
E['court_style'] = st.round(4).to_dict('index')
fig, axes = plt.subplots(1, 2, figsize=(14, 6))
ax = axes[0]
for c, r in st.iterrows():
    ax.scatter(r.fine * 100, r.prison * 100, s=40 + r.n / st.n.max() * 400, color=REGION_COLORS[r.region], alpha=0.85, edgecolor='white', linewidth=1.5, zorder=3)
    ax.annotate(r.court_name, (r.fine * 100, r.prison * 100), xytext=(6, 4), textcoords='offset points', fontsize=9.5)
ax.axvline(df.pen_class.eq(0).mean() * 100, color=GRAY, lw=1, ls='--'); ax.axhline(df.pen_class.eq(2).mean() * 100, color=GRAY, lw=1, ls='--')
ax.set_xlabel('判罰金比例（%）'); ax.set_ylabel('判有期徒刑比例（%）'); ax.set_title('量刑風格：罰金派 vs 徒刑派（圓大小=案件數；虛線=全國）', fontsize=11.5)
ax.legend(handles=[Line2D([], [], marker='o', color=REGION_COLORS[r], lw=0, ms=9, label=r) for r in REGION_ORDER if r in set(st.region)], loc='upper right')
ax = axes[1]
s2 = st.sort_values('probation'); yy = np.arange(len(s2))
ax.barh(yy, s2.probation * 100, color=[REGION_COLORS[r] for r in s2.region], height=0.62)
for y_, v in zip(yy, s2.probation): ax.text(v * 100, y_, f' {v:.1%}', va='center', fontsize=8.5)
ax.set_yticks(yy); ax.set_yticklabels(s2.court_name + '地院'); ax.grid(axis='y', visible=False)
ax.set_xlabel('宣告緩刑比例（%）'); ax.set_title('各地院宣告緩刑的比例', fontsize=11.5); ax.set_xlim(0, s2.probation.max() * 130)
save(fig, 'fig19_court_style.png')

# ======================= G. 法官 vs 法院 =======================
mr = smf.ols(f'log_sent ~ {CTRL}', data=df).fit()
df['r'] = mr.resid
jd = df[df.judge_id.notna()]
jc = jd.groupby('judge_id').agg(n=('r', 'size'), mean=('r', 'mean'), court=('court', 'first'))
jc = jc[jc.n >= 30]
jd = jd[jd.judge_id.isin(jc.index)]
m_c = smf.ols('r ~ C(court)', data=jd).fit(); m_j = smf.ols('r ~ C(judge_id)', data=jd).fit()
E['judge'] = {'n_judges_30': int(len(jc)), 'n_cases': int(len(jd)), 'r2_court': float(m_c.rsquared), 'r2_judge': float(m_j.rsquared),
              'judge_sd_pct': float(np.expm1(jc['mean'].std()) * 100),
              'within_court_judge_sd': float(jc.groupby('court')['mean'].std().mean()),
              'between_court_sd': float(jd.groupby('court').r.mean().std()),
              'n_judges_total': int(df.judge_id.nunique())}
cs = jc.groupby('court')['mean'].agg(['mean', 'size'])
cs = cs[cs['size'] >= 3].sort_values('mean')
fig, ax = plt.subplots(figsize=(10, 0.42 * len(cs) + 2))
for k, c in enumerate(cs.index):
    v = np.expm1(jc[jc.court == c]['mean']) * 100
    reg = nm.region[c]
    ax.plot([v.min(), v.max()], [k, k], color='#d9d9d9', lw=2, zorder=1)
    ax.scatter(v, np.full(len(v), k), s=np.clip(jc[jc.court == c].n / 3, 15, 120), color=REGION_COLORS[reg], alpha=0.75, edgecolor='white', linewidth=1, zorder=3)
    ax.plot(np.expm1(cs.loc[c, 'mean']) * 100, k, '|', color=TEXT, ms=16, mew=2, zorder=4)
ax.axvline(0, color=GRAY, lw=1)
ax.set_yticks(range(len(cs))); ax.set_yticklabels(nm.court_name.reindex(cs.index) + '地院'); ax.grid(axis='y', visible=False)
ax.set_xlabel('法官的平均刑度偏離（%，控制案件特徵；每點=一位匿名法官，黑線=法院平均）')
ax.set_title('同一法院內，不同法官之間的差異（承辦 ≥30 件之法官）', fontsize=12)
save(fig, 'fig20_judge_vs_court.png')

# ======================= H. 年度趨勢延伸 =======================
yr = df.groupby('year').agg(amount_median=('amount', 'median'), amount_mean=('amount', 'mean'), recid=('recidivist', 'mean'),
                            settled=('settled', 'mean'), probation=('probation', 'mean'), supermarket=('supermarket', 'mean'))
raw = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'parsed.parquet'), columns=['date', 'region'])
raw['year'] = raw.date.dt.year
rv = raw.groupby(['region', 'year']).size().unstack(0)
E['region_volume'] = rv.fillna(0).astype(int).to_dict()
items_y = pd.crosstab(df.year, df.item_cat, normalize='index')
E['year_extra'] = yr.round(4).to_dict('index'); E['items_by_year'] = items_y.round(4).to_dict('index')
fig, axes = plt.subplots(1, 3, figsize=(15, 4.3))
ax = axes[0]
ax.plot(yr.index, yr.amount_median, marker='o', ms=7, color=SERIES[2])
for x_, v in yr.amount_median.items(): ax.text(x_, v * 1.03, f'{v:,.0f}', ha='center', fontsize=8.5)
ax.set_title('竊取金額中位數（元）'); ax.set_ylim(0, yr.amount_median.max() * 1.25)
ax = axes[1]
full = [y for y in rv.index if y < 2026]
base = rv.loc[2019 if 2019 in rv.index else rv.index.min()]
for r in REGION_ORDER:
    if r not in rv: continue
    s = rv.loc[full, r] / rv.loc[full[0], r] * 100 if rv.loc[full[0], r] > 0 else None
    if s is None or rv[r].sum() < 200: continue
    ax.plot(full, s, marker='o', ms=6, color=REGION_COLORS[r], label=r)
    ax.text(full[-1] + 0.15, s.iloc[-1], r, va='center', fontsize=9)
ax.axhline(100, color=GRAY, lw=1); ax.set_title(f'判決量變化（{full[0]}年=100，依區域）'); ax.legend(fontsize=9, ncol=2); ax.set_xlim(full[0] - .3, full[-1] + .8)
ax = axes[2]
for k, (col, lab) in enumerate([('recid', '累犯'), ('settled', '和解/賠償'), ('probation', '緩刑')]):
    ax.plot(yr.index, yr[col] * 100, marker='o', ms=6, color=SERIES[k], label=lab)
ax.set_title('各年度比例（%）'); ax.legend(fontsize=9)
for a in axes: a.tick_params(axis='x', rotation=45)
save(fig, 'fig21_trend_extra.png')

json.dump(E, open(os.path.join(OUT, 'stats_extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print(json.dumps({k: E[k] for k in ['kw_by_amount_bin', 'slope_heterogeneity_p', 'judge', 'small']}, ensure_ascii=False, indent=1, default=str))

# ======================= I. 與司法院系統金額分級比較 =======================
sys_bins = [0, 1e4, 3e4, 5e4, 1e5, 3e5, 5e5, 1e6, np.inf]
sys_lab = ['未滿1萬', '1–3萬', '3–5萬', '5–10萬', '10–30萬', '30–50萬', '50–100萬', '100萬以上']
sb = pd.cut(df.amount, sys_bins, labels=sys_lab, right=False).value_counts(normalize=True).reindex(sys_lab).fillna(0)
fine_bins = [0, 100, 300, 1000, 3000, 10000]; fine_lab = ['<100', '100–300', '300–1千', '1千–3千', '3千–1萬']
sub = df[df.amount < 1e4]
fb = sub.groupby(pd.cut(sub.amount, fine_bins, labels=fine_lab, right=False), observed=True).agg(
    n=('jid', 'size'), median=('sent_days', 'median'), mean=('sent_days', 'mean'), prison=('pen_class', lambda s: (s == 2).mean()), fine=('pen_class', lambda s: (s == 0).mean()))
kw_sub = stats.kruskal(*[g.sent_days.values for _, g in sub.groupby(pd.cut(sub.amount, fine_bins, right=False), observed=True)])
E['sys_bracket'] = {'share': sb.round(4).to_dict(), 'below10k': float(sb.iloc[0]), 'fine_bins': fb.round(4).to_dict('index'),
                    'kw_H': float(kw_sub.statistic), 'kw_p': float(kw_sub.pvalue)}
fig, axes = plt.subplots(1, 2, figsize=(13, 4.8), gridspec_kw={'width_ratios': [1, 1.15]})
ax = axes[0]
ax.bar(range(len(sb)), sb.values * 100, color=[SERIES[1]] + [GRAY] * (len(sb) - 1), width=0.7)
for i, v in enumerate(sb.values): ax.text(i, v * 100 + 1, f'{v:.1%}', ha='center', fontsize=9)
ax.set_xticks(range(len(sb))); ax.set_xticklabels(sys_lab, rotation=30); ax.set_ylim(0, 110); ax.grid(axis='x', visible=False)
ax.set_ylabel('本研究樣本占比（%）'); ax.set_title('依司法院系統的金額分級：絕大多數落在第一級', fontsize=11.5)
ax = axes[1]
x = np.arange(len(fb))
ax.bar(x, fb['median'], color=SERIES[0], width=0.65, label='刑度中位數')
ax.plot(x, fb['mean'], color=SERIES[1], marker='s', ms=7, label='刑度平均數')
for xi, (md, n, pr) in enumerate(zip(fb['median'], fb.n, fb.prison)):
    ax.text(xi, md + 0.8, f'{md:.0f}日', ha='center', fontsize=9.5, fontweight='bold')
    ax.text(xi, -6.5, f'n={n:,}\n徒刑{pr:.0%}', ha='center', fontsize=8.5, color='#555555')
ax.set_xticks(x); ax.set_xticklabels(fine_lab); ax.set_ylim(-9, max(fb['mean'].max(), fb['median'].max()) * 1.3)
ax.axhline(0, color='#999999', lw=0.8); ax.grid(axis='x', visible=False); ax.legend(loc='upper left')
ax.set_xlabel('竊取金額（元）'); ax.set_title('同樣「未滿1萬元」，刑度仍隨金額明顯增加', fontsize=11.5)
save(fig, 'fig28_sys_bracket.png')
json.dump(E, open(os.path.join(OUT, 'stats_extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('sys_bracket', E['sys_bracket']['below10k'], fb[['n', 'median', 'mean']].to_dict())

# ======================= J. 法官量刑偏離排行（經驗貝氏收縮） =======================
jd2 = df[df.judge_id.notna()].copy()
g = jd2.groupby('judge_id').agg(n=('r', 'size'), mean=('r', 'mean'), var=('r', 'var'), court=('court', 'first'),
                                court_name=('court_name', 'first'), name=('judge_name', lambda s: s.mode().iat[0] if s.notna().any() else None))
g = g[g.n >= 30].copy()
sigma2 = float(np.average(g['var'], weights=g.n - 1))                       # 法官內（案件間）變異
tau2 = max(float(g['mean'].var() - np.mean(sigma2 / g.n)), 1e-6)           # 法官間真實變異
g['shrink'] = tau2 / (tau2 + sigma2 / g.n)
g['eb'] = g['mean'] * g['shrink']
g['eb_sd'] = np.sqrt(1 / (1 / tau2 + g.n / sigma2))
g['pct'] = np.expm1(g.eb) * 100; g['lo'] = np.expm1(g.eb - 1.96 * g.eb_sd) * 100; g['hi'] = np.expm1(g.eb + 1.96 * g.eb_sd) * 100
g['raw_pct'] = np.expm1(g['mean']) * 100
g['mean_days'] = jd2.groupby('judge_id').sent_days.mean().reindex(g.index)
g['amount_med'] = jd2.groupby('judge_id').amount.median().reindex(g.index)
g['recid'] = jd2.groupby('judge_id').recidivist.mean().reindex(g.index)
g = g.sort_values(['court', 'judge_id'])
g['anon'] = g.court_name + '-' + (g.groupby('court').cumcount() + 1).map('{:02d}'.format)
g['sig'] = (g.lo > 0) | (g.hi < 0)
g = g.sort_values('pct')
g.drop(columns=['var']).to_csv(os.path.join(OUT, 'judge_table_named.csv'), encoding='utf-8-sig')
g.drop(columns=['var', 'name']).to_csv(os.path.join(OUT, 'judge_table_anon.csv'), encoding='utf-8-sig')
E['judge_rank'] = {'n_judges': int(len(g)), 'sigma2': sigma2, 'tau2': tau2, 'judge_sd_pct_eb': float(np.expm1(np.sqrt(tau2)) * 100),
                   'n_sig': int(g.sig.sum()), 'n_sig_pos': int((g.lo > 0).sum()), 'n_sig_neg': int((g.hi < 0).sum()),
                   'min_pct': float(g.pct.min()), 'max_pct': float(g.pct.max())}
top = g[g.n >= 50]
sel = pd.concat([top.head(15), top.tail(15)])
for mode in ['anon', 'named']:
    lab = (sel.anon if mode == 'anon' else sel.name.fillna('（未擷取）') + '（' + sel.court_name + '）') + sel.n.map(lambda v: f'  n={v}')
    fig, ax = plt.subplots(figsize=(10, 10))
    yy = np.arange(len(sel))
    ax.axvline(0, color=GRAY, lw=1)
    for k, (_, r) in enumerate(sel.iterrows()):
        c = SERIES[1] if r.pct > 0 else SERIES[0]
        ax.plot([r.lo, r.hi], [k, k], color=c, lw=2, solid_capstyle='round'); ax.plot(r.pct, k, 'o', color=c, ms=7, mec='white', mew=1.2)
        ax.text(r.hi + 2 if r.pct > 0 else r.lo - 2, k, f'{r.pct:+.0f}%', va='center', ha='left' if r.pct > 0 else 'right', fontsize=8.5)
    ax.axhline(14.5, color='#cccccc', lw=1, ls='--')
    ax.set_yticks(yy); ax.set_yticklabels(lab, fontsize=9); ax.grid(axis='y', visible=False)
    ax.set_xlim(sel.lo.min() - 25, sel.hi.max() + 25); ax.invert_yaxis()
    ax.set_xlabel('調整後刑度偏離（%，經驗貝氏收縮；橫線=95% 可信區間）')
    ax.set_title('量刑偏離最輕（上）與最重（下）的各 15 位法官（承辦 ≥50 件）', fontsize=12)
    ax.text(0.99, -0.1, '控制金額、15 項情狀、金額來源與年度後之殘差；偏離可能受分案方式等未觀察因素影響', transform=ax.transAxes, ha='right', fontsize=8.5, color='#555555')
    save(fig, f'fig30_judge_rank_{mode}.png')
json.dump(E, open(os.path.join(OUT, 'stats_extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('judge_rank', E['judge_rank'])

# ======================= K. 經濟狀況：偷同樣金額，刑度有差嗎？ =======================
import statsmodels.api as sm
EO = ['貧困', '勉持', '小康以上', '未載明']
EC = dict(zip(EO, [SERIES[1], SERIES[3], SERIES[0], GRAY]))
kb = [0, 300, 1000, 3000, 10000, np.inf]; kl = ['300元以下', '300–1千', '1千–3千', '3千–1萬', '1萬以上']
df['kbin'] = pd.cut(df.amount, kb, labels=kl, right=False)
et = df.groupby(['kbin', 'econ'], observed=True).agg(n=('jid', 'size'), mean=('sent_days', 'mean'), median=('sent_days', 'median'),
                                                     prison=('pen_class', lambda s: (s == 2).mean()), fine=('pen_class', lambda s: (s == 0).mean())).reset_index()
et.to_csv(os.path.join(OUT, 'econ_same_amount.csv'), index=False, encoding='utf-8-sig')
# 控制其他因素後的經濟效果（以「小康以上」為基準）
CTRL_E = ' + '.join(['log_amount', 'I(log_amount**2)'] + BIN) + ' + C(amount_src) + C(year) + C(court)'
me = smf.ols(f'log_sent ~ {CTRL_E} + C(econ, Treatment("小康以上"))', data=df).fit(cov_type='HC1')
eff_e = {}
for lv in ['貧困', '勉持', '未載明']:
    k = f'C(econ, Treatment("小康以上"))[T.{lv}]'
    b, s_ = me.params[k], me.bse[k]
    eff_e[lv] = {'pct': float(np.expm1(b) * 100), 'lo': float(np.expm1(b - 1.96 * s_) * 100), 'hi': float(np.expm1(b + 1.96 * s_) * 100), 'p': float(me.pvalues[k])}
eff_e['小康以上'] = {'pct': 0.0, 'lo': 0.0, 'hi': 0.0, 'p': 1.0}
# 經濟 × 金額 交互作用：各經濟等級的金額斜率是否不同
m_a = smf.ols(f'log_sent ~ {CTRL_E} + C(econ)', data=df).fit()
m_b = smf.ols(f'log_sent ~ {CTRL_E} + C(econ) + C(econ):log_amount', data=df).fit()
an_e = sm.stats.anova_lm(m_a, m_b)
slopes = {lv: float(m_b.params.get(f'C(econ)[T.{lv}]:log_amount', 0.0)) for lv in EO}
# 同金額下，各經濟等級的模型預測（平均案件、一般法院）
prof_e = {c: float(df[c].mean()) for c in BIN}
pred_e = {}
for lv in EO:
    pred_e[lv] = {}
    for a in [100, 1000, 10000]:
        d = pd.DataFrame([{**prof_e, 'log_amount': np.log10(a), 'amount_src': 'items', 'year': 2024, 'court': 'KSD', 'econ': lv}])
        pred_e[lv][a] = float(np.expm1(m_b.predict(d).iloc[0]))
# 樣本描述：各經濟等級的被告特徵
desc_e = df.groupby('econ').agg(n=('jid', 'size'), amount=('amount', 'median'), recid=('recidivist', 'mean'), prior=('prior_theft', 'mean'),
                                unemp=('unemployed', 'mean'), settled=('settled', 'mean'), days=('sent_days', 'mean')).reindex(EO)
E['econ'] = {'share': df.econ.value_counts(normalize=True).reindex(EO).round(4).to_dict(), 'effects': eff_e,
             'interaction_F': float(an_e.F.iloc[1]), 'interaction_p': float(an_e['Pr(>F)'].iloc[1]), 'pred': pred_e,
             'desc': desc_e.round(4).to_dict('index'), 'unemployed_effect': E['factor_effects'].get('unemployed'),
             'table': et.astype({'kbin': str}).round(4).to_dict('records')}
fig, axes = plt.subplots(1, 2, figsize=(14, 5.2), gridspec_kw={'width_ratios': [1.6, 1]})
ax = axes[0]; w = 0.2; x = np.arange(len(kl))
for k, lv in enumerate(EO):
    s = et[et.econ == lv].set_index('kbin').reindex(kl)
    ax.bar(x + (k - 1.5) * w, s['mean'], width=w * 0.92, color=EC[lv], label=lv)
    for xi, v, n in zip(x, s['mean'], s.n):
        if not np.isnan(v): ax.text(xi + (k - 1.5) * w, v + 0.6, f'{v:.0f}', ha='center', fontsize=7.5)
ax.set_xticks(x); ax.set_xticklabels(kl); ax.set_ylabel('平均刑度（日）'); ax.set_xlabel('竊取金額')
ax.legend(title='判決記載的經濟狀況', ncol=4, loc='upper left', fontsize=9); ax.grid(axis='x', visible=False)
ax.set_title('偷同樣金額：不同經濟狀況被告的平均刑度（未調整）', fontsize=11.5)
ax = axes[1]; ax.axvline(0, color=GRAY, lw=1)
for k, lv in enumerate(['貧困', '勉持', '小康以上', '未載明']):
    e = eff_e[lv]; c = EC[lv]
    ax.plot([e['lo'], e['hi']], [k, k], color=c, lw=2.2, solid_capstyle='round'); ax.plot(e['pct'], k, 'o', color=c, ms=9, mec='white', mew=1.5)
    ax.text(max(e['hi'], e['pct']) + 1, k, '基準' if lv == '小康以上' else f"{e['pct']:+.1f}%" + ('' if e['p'] < .05 else '（不顯著）'), va='center', fontsize=9.5)
ax.set_yticks(range(4)); ax.set_yticklabels(['貧困', '勉持', '小康以上', '未載明']); ax.invert_yaxis(); ax.grid(axis='y', visible=False)
lim = max(abs(min(v['lo'] for v in eff_e.values())), abs(max(v['hi'] for v in eff_e.values()))) + 8
ax.set_xlim(-lim, lim); ax.set_xlabel('相對「小康以上」的刑度差異（%，95% CI）')
ax.set_title('控制金額、前科、累犯、和解、法院等因素後', fontsize=11.5)
save(fig, 'fig31_econ.png')
json.dump(E, open(os.path.join(OUT, 'stats_extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('econ', {k: round(v['pct'], 1) for k, v in eff_e.items()}, 'interaction p', E['econ']['interaction_p'])

# ======================= L. 緩刑 vs 易科罰金：判有期徒刑反而划算？ =======================
df['outcome'] = np.where(df.probation, df.pen_type + '＋緩刑', df.pen_type)
def _cost(r):
    if r.probation: return r.prob_pay
    return r.fine if r.pen_type == '罰金' else r.sent_days * 1000
df['cost'] = df.apply(_cost, axis=1)
OC = ['罰金', '拘役', '有期徒刑', '罰金＋緩刑', '拘役＋緩刑', '有期徒刑＋緩刑']
po = df.groupby('outcome').agg(n=('jid', 'size'), cost=('cost', 'median'), cost_mean=('cost', 'mean'), days=('sent_days', 'median'), amount=('amount', 'median'),
                               recid=('recidivist', 'mean'), prior=('prior_theft', 'mean'), clean=('clean_record', 'mean'), settled=('settled', 'mean')).reindex(OC)
pr_rate = df.groupby('pen_type').probation.mean().reindex(['罰金', '拘役', '有期徒刑'])
prof = np.select([df.recidivist == 1, (df.clean_record == 1) & (df.settled == 1), df.clean_record == 1], ['累犯', '無前科＋已和解', '無前科、未和解'], '其他')
df['prof'] = prof
pr_prof = df.groupby('prof').probation.mean().reindex(['累犯', '其他', '無前科、未和解', '無前科＋已和解'])
pr_prof_type = df.groupby(['prof', 'pen_type']).probation.mean().unstack().reindex(['累犯', '其他', '無前科、未和解', '無前科＋已和解'])[['罰金', '拘役', '有期徒刑']]
pb = df[df.probation == 1]
conds = {'保護管束': pb.prob_supervision.mean(), '法治教育': pb.prob_edu.mean(), '向公庫支付': (pb.prob_pay > 0).mean(), '義務勞務': pb.prob_service.mean(), '向被害人支付': pb.prob_compensate.mean()}
mprob = smf.logit(f'probation ~ {" + ".join(["log_amount"] + BIN)} + C(econ, Treatment("未載明")) + C(pen_type, Treatment("拘役")) + C(court)', data=df.assign(probation=df.probation.astype(int))).fit(disp=0)
or_pen = {k: float(np.exp(mprob.params[f'C(pen_type, Treatment("拘役"))[T.{k}]'])) for k in ['罰金', '有期徒刑']}
E['probation'] = {'outcomes': po.round(4).to_dict('index'), 'rate_by_pen': pr_rate.round(4).to_dict(), 'rate_by_profile': pr_prof.round(4).to_dict(),
                  'rate_by_profile_pen': pr_prof_type.round(4).to_dict('index'), 'conditions': {k: round(float(v), 4) for k, v in conds.items()},
                  'pay_median': float(pb.prob_pay[pb.prob_pay > 0].median()) if (pb.prob_pay > 0).any() else 0.0, 'n_prob': int(len(pb)),
                  'rate': float(df.probation.mean()), 'or_pen_vs_detention': or_pen,
                  'prison_over6': int((df.prison_m > 6).sum()), 'prison_over6_prob': int(((df.prison_m > 6) & (df.probation == 1)).sum())}
fig, axes = plt.subplots(1, 3, figsize=(16, 5.2), gridspec_kw={'width_ratios': [1.25, 1, 1]})
ax = axes[0]; yy = np.arange(len(OC))[::-1]
cols = [PEN_COLORS[o.replace('＋緩刑', '')] for o in OC]
ax.barh(yy, po.cost / 1000, color=cols, height=0.62, edgecolor=[c for c in cols], hatch=['', '', '', '//', '//', '//'], alpha=1)
for y_, (o, r) in zip(yy, po.iterrows()):
    ax.text(r.cost / 1000 + 1, y_, f'{r.cost:,.0f} 元（n={r.n:,.0f}）', va='center', fontsize=9)
ax.set_yticks(yy); ax.set_yticklabels(OC); ax.grid(axis='y', visible=False); ax.set_xlim(0, po.cost.max() / 1000 * 1.45)
ax.set_xlabel('判決當下要付的錢（中位數，千元）'); ax.set_title('易科罰金／罰金要付錢，緩刑通常不用', fontsize=11.5)
ax = axes[1]; x = np.arange(len(OC))
for k, (col, lab, c) in enumerate([('recid', '累犯', SERIES[6]), ('clean', '無前科', SERIES[3]), ('settled', '已和解', SERIES[4])]):
    ax.bar(x + (k - 1) * 0.27, po[col] * 100, width=0.25, color=c, label=lab)
ax.set_xticks(x); ax.set_xticklabels([o.replace('＋', '\n＋') for o in OC], fontsize=8.5); ax.set_ylabel('%'); ax.legend(fontsize=9); ax.grid(axis='x', visible=False)
ax.set_title('拿到緩刑的人：幾乎都無前科、多半已和解', fontsize=11.5)
ax = axes[2]; px = np.arange(len(pr_prof_type))
for k, t in enumerate(['罰金', '拘役', '有期徒刑']):
    ax.bar(px + (k - 1) * 0.27, pr_prof_type[t] * 100, width=0.25, color=PEN_COLORS[t], label=t)
    for xi, v in zip(px, pr_prof_type[t]):
        if not np.isnan(v): ax.text(xi + (k - 1) * 0.27, v * 100 + 1, f'{v:.0%}', ha='center', fontsize=7.5)
ax.set_xticks(px); ax.set_xticklabels([t.replace('、', '\n').replace('＋', '\n＋') for t in pr_prof_type.index], fontsize=9); ax.set_ylabel('緩刑比例（%）'); ax.legend(fontsize=9, title='宣告刑'); ax.grid(axis='x', visible=False)
ax.set_title('同樣條件的被告，不同刑種的緩刑比例', fontsize=11.5)
save(fig, 'fig32_probation.png')
json.dump(E, open(os.path.join(OUT, 'stats_extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('probation', E['probation']['rate_by_pen'], E['probation']['rate_by_profile'], E['probation']['or_pen_vs_detention'])
