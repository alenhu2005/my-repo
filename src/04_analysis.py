"""
04_analysis.py — 描述統計、全國與各地院趨勢、法院差異檢定（固定效果迴歸）
輸出：figures/*.png、output/stats.json、output/*.csv
"""
import os, json
import numpy as np
import pandas as pd
import statsmodels.formula.api as smf
import statsmodels.api as sm
from scipy import stats
from plotstyle import *

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output'); os.makedirs(OUT, exist_ok=True)
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet'))
funnel = pd.read_csv(os.path.join(ROOT, 'data', 'processed', 'funnel.csv'))
S = {}  # 要寫進報告的數字
S['n_clean'] = len(df)
S['n_raw'] = int(funnel.iloc[0].after)
S['date_min'], S['date_max'] = str(df.date.min().date()), str(df.date.max().date())
S['pen_share'] = df.pen_type.value_counts(normalize=True).round(4).to_dict()
S['amount_median'] = float(df.amount.median()); S['amount_mean'] = float(df.amount.mean())
S['amount_q'] = df.amount.quantile([.1, .25, .5, .75, .9]).round(0).to_dict()
S['sent_median'] = float(df.sent_days.median())
S['sent_by_type_median'] = df.groupby('pen_type').sent_days.median().to_dict()
S['flags_mean'] = df[['recidivist', 'recid_enhanced', 'prior_theft', 'clean_record', 'settled', 'returned', 'confess',
                      'joint', 'foreigner', 'disability', 'elderly', 'supermarket', 'vehicle', 'cash', 'flag_simple', 'unemployed', 'probation']].mean().round(4).to_dict()
S['amount_src'] = df.amount_src.value_counts().to_dict()
S['econ_share'] = df.econ.value_counts(normalize=True).round(4).to_dict()
courts = (df.groupby(['court', 'court_name', 'region']).size().rename('n').reset_index())
S['n_by_court'] = dict(zip(courts.court_name, courts.n.astype(int)))

# ---------- 圖1 清洗漏斗 ----------
f = funnel.copy()
fig, ax = plt.subplots(figsize=(9, 6))
y = np.arange(len(f))[::-1]
ax.barh(y, f.after, color=SERIES[0], height=0.62)
for yi, (a, r) in zip(y, zip(f.after, f.removed)):
    ax.text(a + f.after.max() * 0.01, yi, f'{a:,}' + (f'  (−{r:,})' if r else ''), va='center', fontsize=9.5, color=TEXT)
ax.set_yticks(y); ax.set_yticklabels(f.step); ax.set_xlabel('剩餘判決數'); ax.grid(axis='y', visible=False)
ax.set_xlim(0, f.after.max() * 1.22); ax.set_title('資料清洗漏斗：每一步剩餘筆數')
save(fig, 'fig01_funnel.png')

# ---------- 圖2 全國各年度案件量（母體，含未通過清洗者） ----------
raw = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'parsed.parquet'), columns=['date', 'court'])
raw['year'] = raw.date.dt.year
vol = raw.groupby('year').size()
S['raw_by_year'] = {int(k): int(v) for k, v in vol.items()}
cl = df.groupby('year').size()
fig, ax = plt.subplots(figsize=(8, 4.2))
ax.bar(vol.index - 0.2, vol.values, width=0.38, color=SERIES[0], label='下載的判決（主文含犯竊盜罪）')
ax.bar(cl.index + 0.2, cl.reindex(vol.index).values, width=0.38, color=SERIES[1], label='清洗後分析樣本')
for x, v in vol.items(): ax.text(x - 0.2, v, f'{v:,}', ha='center', va='bottom', fontsize=8)
ax.set_xticks(vol.index); ax.set_xticklabels([f'{y}' + ('\n(1–11月)' if y == 2026 else '') for y in vol.index])
ax.set_ylabel('判決數'); ax.legend(loc='upper left'); ax.grid(axis='x', visible=False)
ax.set_title('各年度普通竊盜判決數')
save(fig, 'fig02_volume_by_year.png')

# ---------- 圖3 金額分布 & 刑種 ----------
fig, axes = plt.subplots(1, 2, figsize=(11, 4.2), gridspec_kw={'width_ratios': [1.6, 1]})
ax = axes[0]
ax.hist(df.log_amount, bins=60, color=SERIES[0], edgecolor='white', linewidth=0.5)
ticks = [1, 2, 3, 4, 5, 6]
ax.set_xticks(ticks); ax.set_xticklabels(['10', '100', '1千', '1萬', '10萬', '100萬'])
ax.axvline(np.log10(df.amount.median()), color=TEXT, lw=1, ls='--')
ax.text(np.log10(df.amount.median()) + 0.05, ax.get_ylim()[1] * 0.92, f'中位數 {df.amount.median():,.0f} 元', fontsize=9.5)
ax.set_xlabel('竊取金額（新臺幣，對數刻度）'); ax.set_ylabel('判決數'); ax.set_title('竊取金額分布'); ax.grid(axis='x', visible=False)
ax = axes[1]
vc = df.pen_type.value_counts().reindex(['罰金', '拘役', '有期徒刑'])
ax.bar(vc.index, vc.values, color=[PEN_COLORS[k] for k in vc.index], width=0.6)
for i, (k, v) in enumerate(vc.items()): ax.text(i, v, f'{v:,}\n({v / len(df):.1%})', ha='center', va='bottom', fontsize=9.5)
ax.set_ylim(0, vc.max() * 1.25); ax.set_title('宣告刑種類'); ax.set_ylabel('判決數'); ax.grid(axis='x', visible=False)
save(fig, 'fig03_amount_pen.png')

# ---------- 圖4 金額 vs 刑度 ----------
bins = [0, 100, 300, 1000, 3000, 10000, 30000, 100000, np.inf]
labels = ['<100', '100–300', '300–1千', '1千–3千', '3千–1萬', '1萬–3萬', '3萬–10萬', '≥10萬']
df['amt_bin'] = pd.cut(df.amount, bins=bins, labels=labels, right=False)
g = df.groupby('amt_bin', observed=True)
share = pd.crosstab(df.amt_bin, df.pen_type, normalize='index').reindex(columns=['罰金', '拘役', '有期徒刑'])
S['pen_share_by_amount'] = share.round(4).to_dict()
fig, axes = plt.subplots(1, 2, figsize=(12, 4.6))
ax = axes[0]
bottom = np.zeros(len(share))
for k in share.columns:
    ax.bar(range(len(share)), share[k], bottom=bottom, color=PEN_COLORS[k], width=0.75, label=k, edgecolor='white', linewidth=2)
    for i, (b, v) in enumerate(zip(bottom, share[k])):
        if v > 0.07: ax.text(i, b + v / 2, f'{v:.0%}', ha='center', va='center', fontsize=8.5, color='white' if k != '罰金' else TEXT)
    bottom += share[k].values
ax.set_xticks(range(len(share))); ax.set_xticklabels(share.index, rotation=30); ax.set_ylim(0, 1)
ax.yaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: f'{v:.0%}'))
ax.set_xlabel('竊取金額（元）'); ax.legend(ncol=3, loc='lower left', bbox_to_anchor=(0, 1.08), borderaxespad=0); ax.grid(False)
ax.set_title('金額越高，有期徒刑比例越高', pad=34)
ax = axes[1]
med = g.sent_days.median(); q1 = g.sent_days.quantile(.25); q3 = g.sent_days.quantile(.75); mean = g.sent_days.mean()
x = np.arange(len(med))
ax.fill_between(x, q1, q3, color=SERIES[0], alpha=0.18, lw=0, label='四分位距 (25%–75%)')
ax.plot(x, med, color=SERIES[0], marker='o', ms=7, label='中位數')
ax.plot(x, mean, color=SERIES[1], marker='s', ms=6, label='平均數')
for xi, v in zip(x, med): ax.text(xi, v * 1.04 + 1, f'{v:.0f}', ha='center', fontsize=8.5)
ax.set_xticks(x); ax.set_xticklabels(med.index, rotation=30); ax.set_ylabel('刑度（日）'); ax.set_xlabel('竊取金額（元）')
ax.set_title('各金額區間的刑度（統一換算為日）'); ax.legend(loc='upper left')
save(fig, 'fig04_amount_vs_sentence.png')
S['sent_median_by_amount'] = med.to_dict(); S['sent_mean_by_amount'] = mean.round(1).to_dict()
S['n_by_amount_bin'] = g.size().to_dict()
r, p = stats.spearmanr(df.amount, df.sent_days); S['spearman_amount_sent'] = [float(r), float(p)]

# ---------- 迴歸：控制案件特徵後的法院固定效果與年度效果 ----------
ctrl = 'log_amount + I(log_amount**2) + recidivist + recid_enhanced + prior_theft + clean_record + settled + returned + confess + joint + foreigner + disability + elderly + supermarket + vehicle + cash + flag_simple + unemployed + C(econ, Treatment("未載明")) + C(amount_src)'
for c in ['recidivist', 'recid_enhanced', 'prior_theft', 'clean_record', 'settled', 'returned', 'confess', 'joint', 'foreigner', 'disability', 'elderly', 'supermarket', 'vehicle', 'cash', 'flag_simple', 'unemployed']:
    df[c] = df[c].astype(int)
ref_court = 'TPD'
m0 = smf.ols(f'log_sent ~ {ctrl} + C(year)', data=df).fit(cov_type='HC1')
m1 = smf.ols(f'log_sent ~ 0 + C(court) + {ctrl} + C(year)', data=df).fit(cov_type='HC1')
m0n = smf.ols(f'log_sent ~ {ctrl} + C(year)', data=df).fit(); m1n = smf.ols(f'log_sent ~ {ctrl} + C(year) + C(court, Treatment("{ref_court}"))', data=df).fit()
an = sm.stats.anova_lm(m0n, m1n)
S['ols_r2_nocourt'] = float(m0.rsquared); S['ols_r2_court'] = float(m1.rsquared)
S['anova_court_F'] = float(an.F.iloc[1]); S['anova_court_p'] = float(an['Pr(>F)'].iloc[1])
coef = m1.params; se = m1.bse; pv = m1.pvalues
key = ['log_amount', 'I(log_amount ** 2)', 'recidivist', 'recid_enhanced', 'prior_theft', 'clean_record', 'settled', 'returned', 'confess', 'joint', 'foreigner', 'disability', 'elderly', 'supermarket', 'vehicle', 'cash', 'flag_simple', 'unemployed']
S['ols_coef'] = {k: [float(coef[k]), float(se[k]), float(pv[k])] for k in key if k in coef}
# 金額彈性：金額加倍時刑度變化 %（於中位數處）
la = np.log10(df.amount.median())
d = (coef['log_amount'] + 2 * coef['I(log_amount ** 2)'] * la) * np.log10(2)
S['amount_double_effect_pct'] = float(np.expm1(d) * 100)
pd.DataFrame({'coef': coef, 'se': se, 'p': pv}).to_csv(os.path.join(OUT, 'ols_court_fe.csv'), encoding='utf-8-sig')

# 法院效果：轉成「相對全國平均」的百分比（中心化）
names = df.drop_duplicates('court').set_index('court')[['court_name', 'region']]
fe = {}
for c in df.court.unique():
    k = f'C(court)[{c}]'
    if k in coef: fe[c] = (coef[k], se[k])
fe = pd.DataFrame(fe, index=['b', 'se']).T
w = df.court.value_counts()
fe['b_c'] = fe.b - np.average(fe.b, weights=w.reindex(fe.index))
fe['pct'] = np.expm1(fe.b_c) * 100
fe['lo'] = np.expm1(fe.b_c - 1.96 * fe.se) * 100; fe['hi'] = np.expm1(fe.b_c + 1.96 * fe.se) * 100
fe = fe.join(names).join(w.rename('n'))
raw_med = df.groupby('court').sent_days.median(); raw_mean = df.groupby('court').sent_days.mean()
fe['raw_median'] = raw_med; fe['raw_mean'] = raw_mean
fe['pct_prison'] = df.groupby('court').pen_class.apply(lambda s: (s == 2).mean())
fe['pct_fine'] = df.groupby('court').pen_class.apply(lambda s: (s == 0).mean())
fe['amount_median'] = df.groupby('court').amount.median()
fe['recid_rate'] = df.groupby('court').recidivist.mean()
fe = fe.sort_values('pct')
S['courts_excluded_small'] = fe[fe.n < 100][['court_name', 'n']].astype({'n': int}).to_dict('index')
fe = fe[fe.n >= 100]   # 法院間比較只納入分析樣本 ≥100 筆的法院（離島三院樣本過少）
fe.to_csv(os.path.join(OUT, 'court_effects.csv'), encoding='utf-8-sig')
S['court_effects'] = fe[['court_name', 'region', 'n', 'pct', 'lo', 'hi', 'raw_median', 'raw_mean', 'pct_prison', 'pct_fine', 'amount_median']].round(4).to_dict('index')

# Kruskal-Wallis：未調整刑度 & 迴歸殘差（扣除法院以外因素）
groups = [g_.values for _, g_ in df.groupby('court').sent_days if len(g_) >= 5]
S['kw_raw'] = [float(x) for x in stats.kruskal(*groups)]
df['resid'] = m0.resid
S['kw_resid'] = [float(x) for x in stats.kruskal(*[g_.values for _, g_ in df.groupby('court').resid if len(g_) >= 5])]
S['kw_region'] = [float(x) for x in stats.kruskal(*[g_.values for _, g_ in df.groupby('region').resid])]

# ---------- 圖5 各法院未調整中位數 vs 調整後效果 ----------
fig, axes = plt.subplots(1, 2, figsize=(13, 7.2), sharey=True)
ordr = fe.index
yy = np.arange(len(ordr))
ax = axes[0]
ax.barh(yy, fe.raw_mean, color=[REGION_COLORS[r] for r in fe.region], height=0.65)
for yi, v, n in zip(yy, fe.raw_mean, fe.n): ax.text(v + 0.5, yi, f'{v:.0f} 日 (n={n:,})', va='center', fontsize=8.5)
ax.set_yticks(yy); ax.set_yticklabels(fe.court_name + '地院'); ax.set_xlabel('平均刑度（日）'); ax.set_title('未調整：各地院平均刑度'); ax.grid(axis='y', visible=False)
ax.set_xlim(0, fe.raw_mean.max() * 1.35)
ax = axes[1]
ax.axvline(0, color=GRAY, lw=1)
for yi, (c, r) in enumerate(fe.iterrows()):
    ax.plot([r.lo, r.hi], [yi, yi], color=REGION_COLORS[r.region], lw=2, solid_capstyle='round')
    ax.plot(r.pct, yi, 'o', color=REGION_COLORS[r.region], ms=8, mec='white', mew=1.5)
    ax.text(max(r.hi, r.pct) + 1.5, yi, f'{r.pct:+.0f}%', va='center', fontsize=8.5)
ax.set_xlabel('相對全國平均的刑度差異（%，控制金額與案件特徵）'); ax.set_title('調整後：同樣的案子，各地院判多重？'); ax.grid(axis='y', visible=False)
from matplotlib.lines import Line2D
ax.legend(handles=[Line2D([], [], marker='o', color=REGION_COLORS[r], lw=0, ms=8, label=r) for r in REGION_ORDER if r in set(fe.region)], loc='lower right', title='區域')
save(fig, 'fig05_court_effects.png')

# ---------- 圖6 全國趨勢（未調整 & 調整後年度效果） ----------
yr = df.groupby('year').agg(mean=('sent_days', 'mean'), median=('sent_days', 'median'), n=('jid', 'size'),
                             prison=('pen_class', lambda s: (s == 2).mean()), fine=('pen_class', lambda s: (s == 0).mean()),
                             amount=('amount', 'median'))
yeff = {df.year.min(): 0.0}
for k, v in m1.params.items():
    if k.startswith('C(year)'): yeff[int(k.split('T.')[1].rstrip(']'))] = v
yr['adj_pct'] = pd.Series({k: np.expm1(v) * 100 for k, v in yeff.items()})
S['year_table'] = yr.round(4).to_dict('index')
fig, axes = plt.subplots(1, 3, figsize=(14, 4.2))
ax = axes[0]
ax.plot(yr.index, yr['mean'], marker='o', color=SERIES[0], ms=7, label='平均')
ax.plot(yr.index, yr['median'], marker='s', color=SERIES[1], ms=6, label='中位數')
for x_, v in yr['mean'].items(): ax.text(x_, v + 1, f'{v:.0f}', ha='center', fontsize=8.5)
ax.set_title('全國刑度（日）'); ax.legend(); ax.set_xticks(yr.index); ax.set_ylim(0, yr['mean'].max() * 1.25)
ax = axes[1]
ax.plot(yr.index, yr.prison * 100, marker='o', color=PEN_COLORS['有期徒刑'], ms=7, label='有期徒刑')
ax.plot(yr.index, yr.fine * 100, marker='o', color=PEN_COLORS['罰金'], ms=7, label='罰金')
ax.plot(yr.index, (1 - yr.prison - yr.fine) * 100, marker='o', color=PEN_COLORS['拘役'], ms=7, label='拘役')
ax.set_title('全國刑種比例（%）'); ax.legend(); ax.set_xticks(yr.index); ax.set_ylim(0, 100)
ax = axes[2]
ax.axhline(0, color=GRAY, lw=1)
ax.plot(yr.index, yr.adj_pct, marker='o', color=SERIES[6], ms=7)
for x_, v in yr.adj_pct.items(): ax.text(x_, v + 1, f'{v:+.0f}%', ha='center', fontsize=8.5)
ax.set_title(f'調整後年度效果（相對{df.year.min()}年）'); ax.set_xticks(yr.index)
for a in axes: a.tick_params(axis='x', rotation=45)
save(fig, 'fig06_national_trend.png')

# ---------- 圖7 各區域趨勢（調整後殘差平均） ----------
df['resid_court'] = m0.resid  # 只控制案件特徵+年度 → 殘差含法院差異
reg = df.groupby(['region', 'year']).agg(mean=('sent_days', 'mean'), adj=('resid_court', 'mean'), n=('jid', 'size')).reset_index()
reg['adj_pct'] = np.expm1(reg.adj) * 100
fig, axes = plt.subplots(1, 2, figsize=(13, 4.6))
for r in REGION_ORDER:
    s = reg[(reg.region == r) & (reg.n >= 15)]
    if s.empty: continue
    for ax, col, fmt in [(axes[0], 'mean', '{:.0f}'), (axes[1], 'adj_pct', '{:+.0f}%')]:
        ax.plot(s.year, s[col], marker='o', ms=7, color=REGION_COLORS[r], label=r, mec='white', mew=1.2)
        ax.text(s.year.iloc[-1] + 0.15, s[col].iloc[-1], r, color=TEXT, va='center', fontsize=9.5)
axes[0].set_title('各區域平均刑度（日，未調整）'); axes[1].set_title('各區域調整後刑度差異（%，相對全國）')
axes[1].axhline(0, color=GRAY, lw=1)
for a in axes: a.legend(ncol=5, loc='upper left', fontsize=9); a.set_xticks(sorted(df.year.unique())); a.set_xlim(df.year.min() - 0.3, df.year.max() + 0.8)
save(fig, 'fig07_region_trend.png')
S['region_table'] = reg.round(4).to_dict('records')
S['region_overall'] = df[df.region != '離島'].groupby('region').agg(n=('jid', 'size'), mean=('sent_days', 'mean'), median=('sent_days', 'median'),
                                                adj=('resid_court', 'mean')).assign(adj_pct=lambda x: np.expm1(x.adj) * 100).round(3).to_dict('index')

# ---------- 圖8 法院 × 年度 熱圖（調整後） ----------
cy = df.groupby(['court', 'year']).agg(adj=('resid_court', 'mean'), n=('jid', 'size')).reset_index()
cy['pct'] = np.expm1(cy.adj) * 100
cy.loc[cy.n < 15, 'pct'] = np.nan
piv = cy.pivot(index='court', columns='year', values='pct').reindex(fe.index[::-1])
full_years = [y for y in piv.columns if y < 2026]
signs = piv[full_years].apply(lambda r: np.sign(r.dropna()), axis=1)
stable_pos = [names.court_name[c] for c in piv.index if (piv.loc[c, full_years].dropna() > 0).all()]
stable_neg = [names.court_name[c] for c in piv.index if (piv.loc[c, full_years].dropna() < 0).all()]
early = piv[full_years[:3]].mean(axis=1); late = piv[full_years[-3:]].mean(axis=1)
chg = (late - early).dropna().sort_values()
S['court_year_stability'] = {'stable_pos': stable_pos, 'stable_neg': stable_neg,
    'n_stable': len(stable_pos) + len(stable_neg), 'n_courts': int(len(piv)),
    'rising': {names.court_name[c]: [round(float(early[c]), 1), round(float(late[c]), 1)] for c in chg.index[-3:][::-1] if chg[c] > 15},
    'falling': {names.court_name[c]: [round(float(early[c]), 1), round(float(late[c]), 1)] for c in chg.index[:3] if chg[c] < -15}}
from matplotlib.colors import LinearSegmentedColormap, TwoSlopeNorm
cmap = LinearSegmentedColormap.from_list('div', [DIVERGING[0], DIVERGING[1], DIVERGING[2]])
fig, ax = plt.subplots(figsize=(10, 7.5))
lim = np.nanpercentile(np.abs(piv.values), 97)
im = ax.imshow(piv.values, cmap=cmap, norm=TwoSlopeNorm(0, -lim, lim), aspect='auto')
for i in range(piv.shape[0]):
    for j in range(piv.shape[1]):
        v = piv.values[i, j]
        ax.text(j, i, '—' if np.isnan(v) else f'{v:+.0f}', ha='center', va='center', fontsize=8, color=TEXT)
ax.set_xticks(range(piv.shape[1])); ax.set_xticklabels(piv.columns)
ax.set_yticks(range(piv.shape[0])); ax.set_yticklabels(names.reindex(piv.index).court_name + '地院')
ax.grid(False); cb = fig.colorbar(im, ax=ax, shrink=0.7); cb.set_label('調整後刑度差異（%）：藍=較輕、紅=較重')
ax.set_title('各地院 × 年度：控制案件特徵後的量刑輕重（樣本 <15 以「—」表示）')
save(fig, 'fig08_court_year_heatmap.png')

json.dump(S, open(os.path.join(OUT, 'stats.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print(json.dumps({k: S[k] for k in ['n_clean', 'pen_share', 'ols_r2_nocourt', 'ols_r2_court', 'anova_court_F', 'anova_court_p', 'amount_double_effect_pct', 'kw_raw', 'kw_resid']}, ensure_ascii=False, indent=1))
