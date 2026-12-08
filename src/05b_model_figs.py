"""
05b_model_figs.py — 讀取 05_model.py 的訓練結果，產生模型比較圖表、ANN 分析、
線性迴歸 vs ANN 比較、法院反事實模擬、置換特徵重要度（ANN 集成、LightGBM）
"""
import os, json, pickle, zlib
import numpy as np
import pandas as pd
import torch, torch.nn as nn
import lightgbm as lgb
from scipy.stats import wilcoxon
from sklearn.metrics import mean_absolute_error, accuracy_score, f1_score, confusion_matrix
from plotstyle import *
from matplotlib.colors import LinearSegmentedColormap as LSC
from matplotlib.lines import Line2D

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output'); MOD = os.path.join(ROOT, 'models')
A = pickle.load(open(os.path.join(MOD, 'artifacts.pkl'), 'rb'))
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
results, P = A['results'], A['P']; tr, va, te = A['tr'], A['va'], A['te']
BIN, SRC, ECON, ITEMS, COURTS, FEAT_NAMES = A['BIN'], A['SRC'], A['ECON'], A['ITEMS'], A['COURTS'], A['FEAT_NAMES']
DETAIL = A['DETAIL']
y_reg = df.log_sent.to_numpy(np.float32); y_cls = df.pen_class.to_numpy(np.int64)
cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy()

# ---- 與 05 相同的特徵 ----
def build_X(d, log_amount=None):
    la = d.log_amount.to_numpy(np.float64) if log_amount is None else log_amount
    z = (la - A['la_mu']) / A['la_sd']
    return np.column_stack([z, z ** 2] + [d[c].astype(float).to_numpy() for c in BIN] + [(d.amount_src == s).to_numpy(float) for s in SRC] +
                           [(d.econ == e).to_numpy(float) for e in ECON] + [(d.item_cat == i).to_numpy(float) for i in ITEMS] + [d[c].astype(float).to_numpy() for c in DETAIL]).astype(np.float32)
X = build_X(df); mu, sd = A['mu'], A['sd']; Xs = ((X - mu) / sd).astype(np.float32)
C1 = np.eye(len(COURTS), dtype=np.float32)[cidx]
names_map = df.drop_duplicates('court').set_index('court')[['court_name', 'region']]

class SentencingNet(nn.Module):
    def __init__(self, n_feat, n_court, use_court=True, use_text=False, d_court=8, d_text=32, hidden=(128, 64), p=0.2):
        super().__init__()
        self.use_court, self.use_text = use_court, use_text
        d_in = n_feat
        if use_court: self.court_emb = nn.Embedding(n_court, d_court); d_in += d_court
        if use_text: self.text_emb = nn.EmbeddingBag(2 ** 17, d_text, mode='mean'); d_in += d_text
        layers = []
        for h in hidden:
            layers += [nn.Linear(d_in, h), nn.BatchNorm1d(h), nn.ReLU(), nn.Dropout(p)]; d_in = h
        self.trunk = nn.Sequential(*layers)
        self.head_reg = nn.Linear(d_in, 1); self.head_cls = nn.Linear(d_in, 3)
    def forward(self, x, c=None, text=None, offsets=None):
        h = [x]
        if self.use_court: h.append(self.court_emb(c))
        if self.use_text: h.append(self.text_emb(text, offsets))
        h = self.trunk(torch.cat(h, 1))
        return self.head_reg(h).squeeze(1), self.head_cls(h)
HPm = A['BEST_HP']
ANNS = []
for sd_ in [42, 1, 2, 3, 4]:
    m = SentencingNet(X.shape[1], len(COURTS), d_court=HPm['d_court'], hidden=tuple(HPm['hidden']), p=HPm['dropout'])
    m.load_state_dict(torch.load(os.path.join(MOD, f'ann_seed{sd_}.pt'))); m.eval(); ANNS.append(m)
def ann_ens(Xs_, c_):
    with torch.no_grad():
        outs = [m(torch.tensor(Xs_), torch.tensor(c_)) for m in ANNS]
    return np.mean([o[0].numpy() for o in outs], 0), np.mean([o[1].softmax(1).numpy() for o in outs], 0)
chk_r, _ = ann_ens(Xs[te[:200]], cidx[te[:200]])
assert np.allclose(chk_r, P['M4 ANN 集成（5 個模型）']['reg'][te[:200]], atol=1e-4), '特徵重建與 05 不一致'
lgb_r = lgb.Booster(model_file=os.path.join(MOD, 'lgb_reg.txt')); lgb_c = lgb.Booster(model_file=os.path.join(MOD, 'lgb_cls.txt'))
X_tree = np.column_stack([X, C1]).astype(np.float32)
assert np.allclose(lgb_r.predict(X_tree[te[:200]]), P['M3 LightGBM（調參）']['reg'][te[:200]], atol=1e-5)

# ================= 日數準確率 =================
# (1) 四捨五入：預測日數四捨五入成整數，與實際換算日數（亦四捨五入）完全相同即算對（拘役 5 日、罰金 5,000 元皆為 5 日）
# (2) ±10 日或 ±50%：預測與實際相差在 10 日以內，或在實際天數一半以內（取較寬者）即算對
true_days = np.round(df.sent_days.to_numpy())
vc = pd.Series(true_days[tr]).value_counts(); COMMON = np.sort(vc[vc >= 30].index.to_numpy())
for n in results:
    pdays = np.expm1(P[n]['reg'][te]); t = true_days[te]
    results[n]['DAY_ACC'] = float((np.round(pdays) == t).mean())
    results[n]['DAY_TOL'] = float((np.abs(np.round(pdays) - t) <= np.maximum(10, 0.5 * t)).mean())   # ±10 日或 ±50%，取較寬者
DAY_INFO = {'common_values': COMMON.astype(int).tolist(), 'n_common': int(len(COMMON)), 'share_on_common': float(np.isin(true_days[te], COMMON).mean()),
            'top_values': [[int(k), int(v)] for k, v in pd.Series(true_days[te]).value_counts().head(10).items()]}
pd.DataFrame(results).T.to_csv(os.path.join(OUT, 'model_results.csv'), encoding='utf-8-sig')

LIN_NAME, ANN_NAME = 'M1 線性迴歸（含法院）', 'M4 ANN 集成（5 個模型）'
beta_lin = A['LIN'][LIN_NAME]['beta']
def lin_pred(Xs_, c_):
    oh = np.eye(len(COURTS))[c_][:, 1:]
    return np.column_stack([np.ones(len(Xs_)), Xs_, oh]) @ beta_lin

# ================= 圖：模型比較 =================
R = pd.DataFrame(results).T
fam = lambda n: GRAY if n.startswith('M0') else SERIES[0] if n[:3].strip() in ('M1', 'M2') else SERIES[2] if n.startswith('M3') else SERIES[6] if n.startswith('M5') else SERIES[1]
names = list(R.index); yy = np.arange(len(names))[::-1]
fig, axes = plt.subplots(1, 4, figsize=(20, 4.2), sharey=True)
for ax, met, lab, fmt_ in [(axes[0], 'MAE_days', '刑度 MAE（日，越低越好）', '{:.2f}'), (axes[1], 'R2_log', 'R²（log 刑度，越高越好）', '{:.3f}'), (axes[2], 'ACC', '刑種準確率（越高越好）', '{:.1%}'), (axes[3], 'DAY_TOL', '日數準確率（±10日或±50%）', '{:.1%}')]:
    vals = R[met].astype(float)
    ax.barh(yy, vals, color=[fam(n) for n in names], height=0.66)
    for y_, v in zip(yy, vals): ax.text(v, y_, ' ' + fmt_.format(v), va='center', fontsize=8.5)
    lo = 0.5 if met == 'ACC' else 0
    ax.set_xlim(lo, vals.max() + 0.06 if met == 'ACC' else vals.max() * 1.2); ax.set_title(lab, fontsize=11.5); ax.grid(axis='y', visible=False)
axes[0].set_yticks(yy); axes[0].set_yticklabels(names, fontsize=9.5)
fig.legend(handles=[Line2D([], [], marker='s', lw=0, ms=10, color=c, label=l) for c, l in [(GRAY, 'baseline'), (SERIES[0], '線性模型（NumPy）'), (SERIES[2], '樹模型（LightGBM）'), (SERIES[1], 'PyTorch ANN'), (SERIES[6], '綜合集成')]],
           loc='upper center', ncol=5, bbox_to_anchor=(0.5, 1.03), fontsize=10)
save(fig, 'fig09_model_compare.png')

# 訓練曲線
fig, ax = plt.subplots(figsize=(8, 4.2))
for key, lab, c in [('ann', 'ANN（含法院，seed 42）', SERIES[0]), ('nocourt', 'ANN（不含法院）', SERIES[2])]:
    h = np.array(A['hist'][key]); ep = np.arange(1, len(h) + 1)
    ax.plot(ep, h[:, 0], color=c, lw=1.4, ls='--', alpha=0.8); ax.plot(ep, h[:, 1], color=c, lw=2, label=lab)
ax.set_xlabel('Epoch'); ax.set_ylabel('Loss（MSE + 0.5×CrossEntropy）'); ax.set_title('ANN 訓練曲線（實線=驗證集、虛線=訓練集；early stopping）'); ax.legend()
save(fig, 'fig10_training_curves.png')

# 最佳模型（測試集 MAE）：預測 vs 實際 & 混淆矩陣
best_name = R.drop(index=[n for n in R.index if n.startswith('M0')]).MAE_days.astype(float).idxmin()
pr, pc = P[best_name]['reg'][te], P[best_name]['prob'][te].argmax(1)
fig, axes = plt.subplots(1, 2, figsize=(12, 5))
ax = axes[0]
hb = ax.hexbin(y_reg[te], pr, gridsize=35, cmap=LSC.from_list('seq', ['#eef5fe'] + BLUE_RAMP), mincnt=1, bins='log')
lim = [0, max(y_reg[te].max(), pr.max()) + 0.2]; ax.plot(lim, lim, color=SERIES[1], lw=1.5, ls='--')
tk = [1, 7, 30, 90, 180, 365, 730]; ax.set_xticks(np.log1p(tk)); ax.set_xticklabels(tk); ax.set_yticks(np.log1p(tk)); ax.set_yticklabels(tk)
ax.set_xlabel('實際刑度（日）'); ax.set_ylabel('預測刑度（日）'); ax.set_title(f'預測 vs 實際：{best_name}', fontsize=11.5); fig.colorbar(hb, ax=ax, label='判決數（log）')
ax = axes[1]; cm = confusion_matrix(y_cls[te], pc, normalize='true'); labs = ['罰金', '拘役', '有期徒刑']
ax.imshow(cm, cmap=LSC.from_list('seq', ['#ffffff'] + BLUE_RAMP), vmin=0, vmax=1)
for i in range(3):
    for j in range(3): ax.text(j, i, f'{cm[i, j]:.0%}', ha='center', va='center', color='white' if cm[i, j] > .5 else TEXT, fontsize=12)
ax.set_xticks(range(3)); ax.set_xticklabels(labs); ax.set_yticks(range(3)); ax.set_yticklabels(labs); ax.grid(False)
ax.set_xlabel('預測刑種'); ax.set_ylabel('實際刑種'); ax.set_title('刑種分類混淆矩陣（列標準化）', fontsize=11.5)
save(fig, 'fig11_pred_vs_actual.png')
CM = confusion_matrix(y_cls[te], pc).tolist()

# ================= ANN 測試集展示 =================
pr_a, pp_a = P[ANN_NAME]['reg'][te], P[ANN_NAME]['prob'][te]; pc_a = pp_a.argmax(1)
err = np.expm1(pr_a) - np.expm1(y_reg[te])
TEST_STATS = {'ann': ANN_NAME, 'within7': float((np.abs(err) <= 7).mean()), 'within15': float((np.abs(err) <= 15).mean()),
              'within30': float((np.abs(err) <= 30).mean()), 'mean_err': float(err.mean()), 'median_abs': float(np.median(np.abs(err))), 'n_test': int(len(te)),
              'by_type_mae': {k: float(np.abs(err[y_cls[te] == i]).mean()) for i, k in enumerate(['罰金', '拘役', '有期徒刑'])}}
fig, axes = plt.subplots(1, 2, figsize=(13, 4.5))
ax = axes[0]; ax.hist(np.clip(err, -120, 120), bins=60, color=SERIES[0], edgecolor='white', linewidth=0.5); ax.axvline(0, color=TEXT, lw=1)
ax.set_xlabel('預測誤差（預測 − 實際，日；超過 ±120 截斷）'); ax.set_ylabel('測試案件數'); ax.set_title(f'ANN 集成：測試集誤差分布（n={len(te):,}）', fontsize=11.5)
ax.text(0.98, 0.95, f'誤差 ±7 日內：{TEST_STATS["within7"]:.1%}\n誤差 ±15 日內：{TEST_STATS["within15"]:.1%}\n誤差 ±30 日內：{TEST_STATS["within30"]:.1%}',
        transform=ax.transAxes, ha='right', va='top', fontsize=10, bbox=dict(boxstyle='round', fc='white', ec='#dddddd'))
ax = axes[1]; d_te = df.iloc[te].assign(err=np.abs(err))
bb = pd.cut(d_te.amount, [0, 300, 1000, 3000, 10000, 30000, np.inf], right=False, labels=['<300', '300–1千', '1千–3千', '3千–1萬', '1萬–3萬', '≥3萬'])
mae_b = d_te.groupby(bb, observed=True).err.mean()
ax.bar(range(len(mae_b)), mae_b.values, color=SERIES[0], width=0.65)
for i, v in enumerate(mae_b.values): ax.text(i, v, f'{v:.1f}', ha='center', va='bottom', fontsize=9)
ax.set_xticks(range(len(mae_b))); ax.set_xticklabels(mae_b.index); ax.grid(axis='x', visible=False); ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('MAE（日）'); ax.set_title('不同金額區間的測試集誤差', fontsize=11.5)
save(fig, 'fig23_test_error.png'); TEST_STATS['mae_by_amount'] = mae_b.round(2).to_dict()
rs = np.random.default_rng(7).choice(len(te), 12, replace=False)
def fmt_sent(row):
    if row.pen_type == '有期徒刑': return f'有期徒刑{row.prison_m:.0f}月'
    if row.pen_type == '拘役': return f'拘役{row.detention_d:.0f}日'
    return f'罰金{row.fine:,.0f}元'
LABS = ['罰金', '拘役', '有期徒刑']
show = [{'法院': df.iloc[te[k]].court_name + '地院', '年度': int(df.iloc[te[k]].year), '竊取金額(元)': f'{df.iloc[te[k]].amount:,.0f}', '標的': df.iloc[te[k]].item_cat,
         '累犯': '是' if df.iloc[te[k]].recidivist else '否', '和解': '是' if df.iloc[te[k]].settled else '否', '經濟': df.iloc[te[k]].econ,
         '實際判決': fmt_sent(df.iloc[te[k]]), '實際(日)': round(float(df.iloc[te[k]].sent_days), 1),
         'ANN預測(日)': round(float(np.expm1(pr_a[k])), 1), 'ANN預測刑種': LABS[int(pc_a[k])]} for k in rs]
pd.DataFrame(show).to_csv(os.path.join(OUT, 'test_examples.csv'), index=False, encoding='utf-8-sig')

# ================= 線性迴歸 vs ANN =================
p_lin, c_lin = P[LIN_NAME]['reg'], P[LIN_NAME]['prob'].argmax(1)
yt_d = np.expm1(y_reg[te]); e_lin = np.abs(np.expm1(p_lin[te]) - yt_d); e_ann = np.abs(np.expm1(pr_a) - yt_d)
bs = np.random.default_rng(0); boot = [np.mean(e_lin[i] - e_ann[i]) for i in (bs.integers(0, len(te), len(te)) for _ in range(2000))]
W_ = wilcoxon(e_lin, e_ann)
d_cmp = df.iloc[te].assign(e_lin=e_lin, e_ann=e_ann, p_lin=np.expm1(p_lin[te]), p_ann=np.expm1(pr_a), gap=np.abs(np.expm1(p_lin[te]) - np.expm1(pr_a)))
amtb = pd.cut(d_cmp.amount, [0, 300, 1000, 3000, 10000, 30000, np.inf], right=False, labels=['<300', '300–1千', '1千–3千', '3千–1萬', '1萬–3萬', '≥3萬'])
by_amt = d_cmp.groupby(amtb, observed=True)[['e_lin', 'e_ann']].mean(); by_type = d_cmp.groupby('pen_type')[['e_lin', 'e_ann']].mean()
pd_grid = np.array([30, 100, 300, 1000, 3000, 10000, 30000, 100000, 300000], dtype=np.float64)
pdp_lin, pdp_ann = [], []
for a in pd_grid:
    Xm = build_X(df.iloc[te], np.full(len(te), np.log10(a))); Xm = ((Xm - mu) / sd).astype(np.float32)
    pdp_lin.append(float(np.expm1(lin_pred(Xm, cidx[te])).mean())); pdp_ann.append(float(np.expm1(ann_ens(Xm, cidx[te])[0]).mean()))
fig, axes = plt.subplots(2, 2, figsize=(13, 9.5))
ax = axes[0, 0]
hb = ax.hexbin(np.log1p(d_cmp.p_lin), np.log1p(d_cmp.p_ann), gridsize=35, cmap=LSC.from_list('seq', ['#eef5fe'] + BLUE_RAMP), mincnt=1, bins='log')
lim = [np.log1p(1), np.log1p(max(d_cmp.p_lin.max(), d_cmp.p_ann.max()))]; ax.plot(lim, lim, color=SERIES[1], ls='--', lw=1.5)
tk = [1, 7, 30, 90, 365]; ax.set_xticks(np.log1p(tk)); ax.set_xticklabels(tk); ax.set_yticks(np.log1p(tk)); ax.set_yticklabels(tk)
r_pred = float(np.corrcoef(p_lin[te], pr_a)[0, 1]); ax.set_xlabel('線性迴歸預測（日）'); ax.set_ylabel('ANN 集成預測（日）'); ax.set_title(f'兩模型對同一案件的預測（r = {r_pred:.3f}）', fontsize=11.5)
ax = axes[0, 1]; x = np.arange(len(by_amt))
ax.bar(x - 0.2, by_amt.e_lin, width=0.38, color=SERIES[0], label='線性迴歸'); ax.bar(x + 0.2, by_amt.e_ann, width=0.38, color=SERIES[1], label='ANN 集成')
for xi, a_, b_ in zip(x, by_amt.e_lin, by_amt.e_ann): ax.text(xi - 0.2, a_, f'{a_:.0f}', ha='center', va='bottom', fontsize=8); ax.text(xi + 0.2, b_, f'{b_:.0f}', ha='center', va='bottom', fontsize=8)
ax.set_xticks(x); ax.set_xticklabels(by_amt.index); ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('MAE（日）'); ax.set_title('各金額區間的測試集誤差', fontsize=11.5); ax.legend(); ax.grid(axis='x', visible=False)
ax = axes[1, 0]
ax.plot(pd_grid, pdp_lin, marker='o', ms=7, color=SERIES[0], label='線性迴歸（log 金額＋平方項）'); ax.plot(pd_grid, pdp_ann, marker='s', ms=7, color=SERIES[1], label='ANN 集成')
ax.set_xscale('log'); ax.set_xticks(pd_grid); ax.set_xticklabels(['30', '100', '300', '1千', '3千', '1萬', '3萬', '10萬', '30萬'])
ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('平均預測刑度（日）'); ax.legend(loc='upper left'); ax.set_title('部分相依圖：兩模型學到的「金額 → 刑度」曲線', fontsize=11.5)
ax = axes[1, 1]; bt = by_type.reindex(LABS); x = np.arange(3)
ax.bar(x - 0.2, bt.e_lin, width=0.38, color=SERIES[0], label='線性迴歸'); ax.bar(x + 0.2, bt.e_ann, width=0.38, color=SERIES[1], label='ANN 集成')
for xi, a_, b_ in zip(x, bt.e_lin, bt.e_ann): ax.text(xi - 0.2, a_, f'{a_:.1f}', ha='center', va='bottom', fontsize=8.5); ax.text(xi + 0.2, b_, f'{b_:.1f}', ha='center', va='bottom', fontsize=8.5)
ax.set_xticks(x); ax.set_xticklabels(LABS); ax.set_ylabel('MAE（日）'); ax.set_title('依實際刑種分組的誤差', fontsize=11.5); ax.legend(); ax.grid(axis='x', visible=False)
fig.suptitle('線性迴歸 vs ANN 集成：測試集預測差異', fontsize=13, fontweight='bold', y=1.0)
save(fig, 'fig24_lin_vs_ann.png')
fig, axes = plt.subplots(1, 2, figsize=(11, 4.4))
for ax, (nm_, cc) in zip(axes, [('線性（softmax 迴歸）', c_lin[te]), ('ANN 集成', pc_a)]):
    cm = confusion_matrix(y_cls[te], cc, normalize='true'); ax.imshow(cm, cmap=LSC.from_list('seq', ['#ffffff'] + BLUE_RAMP), vmin=0, vmax=1)
    for i in range(3):
        for j in range(3): ax.text(j, i, f'{cm[i, j]:.0%}', ha='center', va='center', color='white' if cm[i, j] > .5 else TEXT, fontsize=12)
    ax.set_xticks(range(3)); ax.set_xticklabels(LABS); ax.set_yticks(range(3)); ax.set_yticklabels(LABS); ax.grid(False)
    ax.set_xlabel('預測刑種'); ax.set_ylabel('實際刑種'); ax.set_title(f'{nm_}：準確率 {accuracy_score(y_cls[te], cc):.1%}', fontsize=11.5)
save(fig, 'fig25_cm_lin_vs_ann.png')
top_gap = d_cmp.nlargest(max(20, len(d_cmp) // 20), 'gap')
COMPARE = {'lin': LIN_NAME, 'ann': ANN_NAME, 'mae_lin': float(e_lin.mean()), 'mae_ann': float(e_ann.mean()), 'mae_diff': float(np.mean(e_lin - e_ann)),
           'mae_diff_ci': [float(np.percentile(boot, 2.5)), float(np.percentile(boot, 97.5))], 'wilcoxon_p': float(W_.pvalue),
           'ann_better_share': float((e_ann < e_lin).mean()), 'r_pred': r_pred, 'by_amount': by_amt.round(2).to_dict('index'), 'by_type': by_type.round(2).to_dict('index'),
           'pdp_grid': pd_grid.tolist(), 'pdp_lin': pdp_lin, 'pdp_ann': pdp_ann, 'acc_lin': float(accuracy_score(y_cls[te], c_lin[te])), 'acc_ann': float(accuracy_score(y_cls[te], pc_a)),
           'f1_lin': float(f1_score(y_cls[te], c_lin[te], average='macro')), 'f1_ann': float(f1_score(y_cls[te], pc_a, average='macro')),
           'params_lin': int(results[LIN_NAME].get('params', 0)), 'params_ann': int(results[ANN_NAME].get('params', 0)),
           'sec_lin': float(results[LIN_NAME].get('train_sec', 0)), 'sec_ann': float(results[ANN_NAME].get('train_sec', 0)),
           'gap_profile': {'amount_median_all': float(d_cmp.amount.median()), 'amount_median_gap': float(top_gap.amount.median()), 'recid_all': float(d_cmp.recidivist.mean()),
                           'recid_gap': float(top_gap.recidivist.mean()), 'prison_all': float((d_cmp.pen_class == 2).mean()), 'prison_gap': float((top_gap.pen_class == 2).mean())}}

# ================= 各法院對比（ANN 集成反事實）=================
BIGC = [c for c in COURTS if (df.court == c).sum() >= 100]
cf = {}
for c in BIGC:
    r_, p_ = ann_ens(Xs[te], np.full(len(te), COURTS.index(c)))
    cf[c] = {'pred_days': float(np.expm1(r_).mean()), 'p_fine': float(p_[:, 0].mean()), 'p_prison': float(p_[:, 2].mean())}
cf = pd.DataFrame(cf).T.join(names_map); cf['index'] = cf.pred_days / cf.pred_days.mean() * 100
fe = pd.read_csv(os.path.join(OUT, 'court_effects.csv'), index_col=0); cf = cf.join(fe[['pct', 'n']]).sort_values('index')
cf.to_csv(os.path.join(OUT, 'court_counterfactual.csv'), encoding='utf-8-sig')
fig, axes = plt.subplots(1, 2, figsize=(14, 7), gridspec_kw={'width_ratios': [1.3, 1]})
ax = axes[0]; yy = np.arange(len(cf)); ax.axvline(100, color=GRAY, lw=1)
ax.barh(yy, cf['index'] - 100, left=100, color=[REGION_COLORS[r] for r in cf.region], height=0.62)
for yi, (v, d) in enumerate(zip(cf['index'], cf.pred_days)): ax.text(v + (1 if v >= 100 else -1), yi, f'{v:.0f}（{d:.0f}日）', va='center', ha='left' if v >= 100 else 'right', fontsize=8.5)
ax.set_yticks(yy); ax.set_yticklabels(cf.court_name + '地院'); ax.grid(axis='y', visible=False)
ax.set_xlabel('量刑指數（各院平均=100）'); ax.set_title('反事實模擬：同一批案件送到不同地院，ANN 集成預測的平均刑度', fontsize=11.5)
lo, hi = cf['index'].min(), cf['index'].max(); ax.set_xlim(lo - (hi - lo) * 0.35, hi + (hi - lo) * 0.35)
ax.legend(handles=[Line2D([], [], marker='s', color=REGION_COLORS[r], lw=0, ms=9, label=r) for r in REGION_ORDER if r in set(cf.region)], loc='lower right', title='區域')
Emb = np.mean([m.court_emb.weight.detach().numpy() for m in ANNS[:1]], 0)[[COURTS.index(c) for c in BIGC]]
Ec = Emb - Emb.mean(0); U, Sv, Vt = np.linalg.svd(Ec, full_matrices=False); P2 = Ec @ Vt[:2].T
ax = axes[1]
for i, c in enumerate(BIGC):
    ax.scatter(P2[i, 0], P2[i, 1], s=90, color=REGION_COLORS[names_map.loc[c, 'region']], edgecolor='white', linewidth=1.5, zorder=3)
    ax.annotate(names_map.loc[c, 'court_name'], (P2[i, 0], P2[i, 1]), xytext=(5, 4), textcoords='offset points', fontsize=9.5)
ax.set_xlabel(f'PC1（解釋 {Sv[0] ** 2 / np.sum(Sv ** 2):.0%} 變異）'); ax.set_ylabel(f'PC2（解釋 {Sv[1] ** 2 / np.sum(Sv ** 2):.0%} 變異）'); ax.set_title('法院 Embedding（ANN，seed 42）的 PCA 投影', fontsize=11.5)
save(fig, 'fig12_court_model_compare.png')
r_cf_fe = float(np.corrcoef(cf['index'], cf.pct)[0, 1]); pc1_corr = float(abs(np.corrcoef(P2[:, 0], cf.reindex(BIGC)['index'])[0, 1]))
# 標準被告模擬
grid = np.array([50, 100, 300, 1000, 3000, 10000, 30000, 100000], dtype=np.float64)
std_df = pd.DataFrame([{**{c: 0 for c in BIN + DETAIL}, 'confess': 1, 'flag_simple': 1, 'bare_hand': 1, 'amount_src': 'items', 'econ': '未載明', 'item_cat': '其他', 'log_amount': np.log10(a)} for a in grid])
Xstd = ((build_X(std_df) - mu) / sd).astype(np.float32)
curves = {}
for c in BIGC:
    r_, p_ = ann_ens(Xstd, np.full(len(grid), COURTS.index(c))); curves[c] = {'days': np.expm1(r_).tolist(), 'p_prison': p_[:, 2].tolist()}
D = pd.DataFrame({c: curves[c]['days'] for c in BIGC}, index=grid)
fig, axes = plt.subplots(1, 2, figsize=(14, 5)); ax = axes[0]; k_at = list(grid).index(10000)
lo_c, hi_c = D.iloc[k_at].idxmin(), D.iloc[k_at].idxmax()
for c in BIGC:
    if c not in (lo_c, hi_c): ax.plot(grid, D[c], color='#cfcfcf', lw=1.2, zorder=1)
ax.plot(grid, D.mean(axis=1), color=TEXT, lw=2.2, ls='--', label='各院平均', zorder=2)
for c, col in [(hi_c, SERIES[1]), (lo_c, SERIES[0])]:
    ax.plot(grid, D[c], color=col, lw=2.5, marker='o', ms=6, label=names_map.loc[c, 'court_name'] + '地院', zorder=3)
    ax.text(grid[-1] * 1.15, D[c].iloc[-1], names_map.loc[c, 'court_name'], color=TEXT, va='center', fontsize=10)
ax.set_xscale('log'); ax.set_xticks(grid); ax.set_xticklabels(['50', '100', '300', '1千', '3千', '1萬', '3萬', '10萬']); ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('ANN 集成預測刑度（日）'); ax.legend(loc='upper left')
ax.set_title('標準被告（初犯、坦承、未和解）：金額 × 法院 → 預測刑度', fontsize=11.5)
ax = axes[1]; tbl = D.loc[[1000.0, 10000.0]].T; tbl = tbl.assign(name=names_map.court_name.reindex(tbl.index)).sort_values(10000.0); yy = np.arange(len(tbl))
ax.barh(yy + 0.2, tbl[10000.0], height=0.38, color=SERIES[0], label='偷 1 萬元'); ax.barh(yy - 0.2, tbl[1000.0], height=0.38, color=SERIES[2], label='偷 1 千元')
for y_, a_, b_ in zip(yy, tbl[1000.0], tbl[10000.0]): ax.text(b_, y_ + 0.2, f' {b_:.0f}', va='center', fontsize=8); ax.text(a_, y_ - 0.2, f' {a_:.0f}', va='center', fontsize=8)
ax.set_yticks(yy); ax.set_yticklabels(tbl.name + '地院'); ax.grid(axis='y', visible=False); ax.legend(loc='lower right'); ax.set_xlabel('預測刑度（日）'); ax.set_title('同一位標準被告，在各地院的預測刑度', fontsize=11.5)
save(fig, 'fig22_model_same_amount.png')
STD_CURVES = {names_map.loc[c, 'court_name']: {str(int(g)): round(v, 1) for g, v in zip(grid, curves[c]['days'])} for c in BIGC}
STD_PRISON = {names_map.loc[c, 'court_name']: {str(int(g)): round(v, 3) for g, v in zip(grid, curves[c]['p_prison'])} for c in BIGC}
# ================= 實際判決 vs 預測（散點＋中位數）=================
amt_all, days_all = df.amount.to_numpy(np.float64), df.sent_days.to_numpy(np.float64)
edges = np.logspace(1, np.log10(3e5), 19)
def binmed(a, v, min_n=30):
    k = np.digitize(a, edges) - 1; out = []
    for j in range(len(edges) - 1):
        m = k == j
        if m.sum() >= min_n: out.append((np.sqrt(edges[j] * edges[j + 1]), float(np.median(v[m])), int(m.sum())))
    return np.array(out)
DTK = [1, 3, 10, 30, 90, 180, 365, 730]
def day_axis(ax):
    ax.set_xscale('log'); ax.set_yscale('log'); ax.set_ylim(0.8, 1000); ax.set_xlim(10, 3e5)
    ax.set_yticks(DTK); ax.set_yticklabels(DTK); ax.minorticks_off()
    ax.set_xticks([10, 100, 1000, 10000, 100000]); ax.set_xticklabels(['10', '100', '1千', '1萬', '10萬'])
    ax.set_xlabel('竊取金額（元，對數刻度）'); ax.set_ylabel('刑度（換算日數，對數刻度）')
SHOWM = [(LIN_NAME, SERIES[0], '線性迴歸'), ('M3 LightGBM（調參）', SERIES[2], 'LightGBM'), (ANN_NAME, SERIES[1], 'ANN 集成')]
fig, axes = plt.subplots(1, 2, figsize=(14, 5.4))
ax = axes[0]
ax.scatter(amt_all[te], days_all[te], s=6, color=GRAY, alpha=0.22, lw=0, label=f'實際判決（測試集 {len(te):,} 筆）', zorder=1)
act = binmed(amt_all[te], days_all[te]); ax.plot(act[:, 0], act[:, 1], color=TEXT, lw=2.6, ls='--', label='實際判決中位數', zorder=3)
AVP = {'actual': act.tolist()}
for n, c, lab in SHOWM:
    pm = binmed(amt_all[te], np.expm1(P[n]['reg'][te])); ax.plot(pm[:, 0], pm[:, 1], color=c, lw=2.2, label=f'{lab} 預測中位數', zorder=2); AVP[n] = pm.tolist()
day_axis(ax); ax.legend(loc='upper left', fontsize=9.5); ax.set_title('測試集：每件判決的實際刑度與模型預測（各金額區間中位數）', fontsize=11.5)
# 右：與「標準被告」條件相同的實際判決 vs 標準被告的預測曲線
core0 = ['recidivist', 'recid_enhanced', 'prior_theft', 'settled', 'returned', 'joint']   # 主要情狀皆無；其他次要旗標不限
mstd = (df.confess == 1) & (df.flag_simple == 1) & (df[core0].sum(axis=1) == 0)
ax = axes[1]
ax.scatter(amt_all[mstd], days_all[mstd], s=6, color=GRAY, alpha=0.22, lw=0, label=f'條件相近的實際判決（{int(mstd.sum()):,} 筆）', zorder=1)
act2 = binmed(amt_all[mstd.to_numpy()], days_all[mstd.to_numpy()], min_n=20); ax.plot(act2[:, 0], act2[:, 1], color=TEXT, lw=2.6, ls='--', label='實際判決中位數', zorder=3)
g2 = np.logspace(1, np.log10(3e5), 40)
sdf = pd.DataFrame([{**{c: 0 for c in BIN + DETAIL}, 'confess': 1, 'flag_simple': 1, 'bare_hand': 1, 'amount_src': 'items', 'econ': '未載明', 'item_cat': '其他', 'log_amount': np.log10(a)} for a in g2])
Xs2 = ((build_X(sdf) - mu) / sd).astype(np.float32); X2 = build_X(sdf)
wc = df.court.value_counts().reindex(COURTS).fillna(0).to_numpy(); wc = wc / wc.sum()
def court_avg(fn):   # 依各法院案件數加權平均（log 尺度）
    return np.expm1(sum(w * fn(i) for i, w in enumerate(wc)))
curv = {LIN_NAME: court_avg(lambda i: lin_pred(Xs2, np.full(len(g2), i))),
        'M3 LightGBM（調參）': court_avg(lambda i: lgb_r.predict(np.column_stack([X2, np.tile(np.eye(len(COURTS), dtype=np.float32)[i], (len(g2), 1))]))),
        ANN_NAME: court_avg(lambda i: ann_ens(Xs2, np.full(len(g2), i))[0])}
for n, c, lab in SHOWM: ax.plot(g2, curv[n], color=c, lw=2.2, label=f'{lab} 預測', zorder=2)
day_axis(ax); ax.legend(loc='upper left', fontsize=9.5); ax.set_title('標準被告（初犯、坦承、簡易程序、未和解、未發還）', fontsize=11.5)
save(fig, 'fig34_actual_vs_pred.png')
def at(arr, a):   # 取最接近金額 a 的區間；最近的區間離 a 超過 1.5 倍則視為無資料
    arr = np.asarray(arr); k = np.abs(np.log(arr[:, 0] / a)).argmin()
    return float(arr[k, 1]) if abs(np.log(arr[k, 0] / a)) < np.log(1.5) else None
AVP_STATS = {'n_std': int(mstd.sum()), 'test': {k: {'1000': at(v, 1000), '10000': at(v, 10000)} for k, v in AVP.items()},
             'std_actual': {'1000': at(act2, 1000), '10000': at(act2, 10000)},
             'std_pred': {n: {'1000': float(np.interp(np.log(1000), np.log(g2), curv[n])), '10000': float(np.interp(np.log(10000), np.log(g2), curv[n]))} for n, _, _ in SHOWM},
             'geo': {str(k): {'actual': float(np.expm1(y_reg[te][(amt_all[te] > k / 1.4142) & (amt_all[te] < k * 1.4142)].mean())),
                              'ann': float(np.expm1(P[ANN_NAME]['reg'][te][(amt_all[te] > k / 1.4142) & (amt_all[te] < k * 1.4142)].mean()))} for k in (1000, 10000)},
             'test_spread': {'p10_1k': float(np.percentile(days_all[te][(amt_all[te] > 700) & (amt_all[te] < 1400)], 10)), 'p90_1k': float(np.percentile(days_all[te][(amt_all[te] > 700) & (amt_all[te] < 1400)], 90))}}

per_court = df.iloc[te].assign(err=np.abs(err)).groupby('court_name').agg(n=('err', 'size'), MAE=('err', 'mean')).sort_values('MAE')
per_court.to_csv(os.path.join(OUT, 'per_court_mae.csv'), encoding='utf-8-sig')

# ================= 置換特徵重要度（ANN 集成、LightGBM）=================
GROUPS = {'竊取金額': [0, 1]}
for j, c in enumerate(BIN): GROUPS[c] = [2 + j]
off = 2 + len(BIN)
GROUPS['金額來源'] = list(range(off, off + len(SRC))); off += len(SRC)
GROUPS['經濟狀況'] = list(range(off, off + len(ECON))); off += len(ECON)
GROUPS['竊取標的'] = list(range(off, off + len(ITEMS))); off += len(ITEMS)
for j, c in enumerate(DETAIL): GROUPS[c] = [off + j]
GROUPS['審理法院'] = 'court'
LAB = {'prior_exec': '前案入監執行', 'prior_merge': '前案合併執行', 'prior_other': '其他罪前案', 'continuous': '接續犯', 'multi_items': '偷多樣（附表）', 'bare_hand': '徒手', 'tool': '使用工具', 'recycle': '撿拾回收物', 'night': '夜間／凌晨', 'residence': '住處內', 'parking': '停車場／路邊', 'drug': '與毒品有關',
       'recidivist': '累犯', 'recid_enhanced': '累犯加重', 'prior_theft': '竊盜前科', 'clean_record': '素行良好', 'settled': '和解/賠償', 'returned': '贓物發還',
       'confess': '坦承犯行', 'joint': '共同犯罪', 'foreigner': '外國人', 'disability': '身心障礙', 'elderly': '高齡', 'supermarket': '商店/超商',
       'vehicle': '交通工具', 'cash': '現金/錢包', 'flag_simple': '簡易程序', 'unemployed': '無業'}
rng = np.random.default_rng(0); Xte, cte = Xs[te].copy(), cidx[te].copy(); Xte_tree = X_tree[te].copy()
def scores_ann(Xa, ca):
    r_, p_ = ann_ens(Xa, ca); return mean_absolute_error(yt_d, np.expm1(r_)), accuracy_score(y_cls[te], p_.argmax(1))
def scores_lgb(Xa):
    return mean_absolute_error(yt_d, np.expm1(lgb_r.predict(Xa))), accuracy_score(y_cls[te], lgb_c.predict(Xa).argmax(1))
base_a, base_l = scores_ann(Xte, cte), scores_lgb(Xte_tree)
imp = []
for g, cols in GROUPS.items():
    ra, rl = [], []
    for rep in range(3):
        perm_ = rng.permutation(len(te))
        Xa, ca, Xl = Xte.copy(), cte.copy(), Xte_tree.copy()
        if cols == 'court':
            ca = cte[perm_]; Xl[:, X.shape[1]:] = Xte_tree[perm_, X.shape[1]:]
        else:
            Xa[:, cols] = Xte[perm_][:, cols]; Xl[:, cols] = Xte_tree[perm_][:, cols]
        ra.append(scores_ann(Xa, ca)); rl.append(scores_lgb(Xl))
    ra, rl = np.mean(ra, 0), np.mean(rl, 0)
    imp.append({'group': LAB.get(g, g), 'ann_mae': ra[0] - base_a[0], 'ann_acc': (base_a[1] - ra[1]) * 100, 'lgb_mae': rl[0] - base_l[0], 'lgb_acc': (base_l[1] - rl[1]) * 100})
IMP = pd.DataFrame(imp).sort_values('ann_mae')
IMP.to_csv(os.path.join(OUT, 'permutation_importance.csv'), index=False, encoding='utf-8-sig')
top = IMP[IMP.group.isin(set(IMP.nlargest(14, 'ann_mae').group) | set(IMP.nlargest(14, 'lgb_mae').group) | {'經濟狀況', '無業'})].sort_values('ann_mae')
fig, axes = plt.subplots(1, 2, figsize=(14, 0.36 * len(top) + 2), sharey=True)
yy = np.arange(len(top))
for ax, (col_a, col_l, lab, unit) in zip(axes, [('ann_mae', 'lgb_mae', '打亂後刑度 MAE 增加（日）', '{:+.2f}'), ('ann_acc', 'lgb_acc', '打亂後刑種準確率下降（百分點）', '{:+.2f}')]):
    ax.barh(yy + 0.2, top[col_a], height=0.38, color=SERIES[1], label='ANN 集成'); ax.barh(yy - 0.2, top[col_l], height=0.38, color=SERIES[2], label='LightGBM')
    for y_, a_, b_ in zip(yy, top[col_a], top[col_l]):
        ax.text(max(a_, 0), y_ + 0.2, ' ' + unit.format(a_), va='center', fontsize=7.5); ax.text(max(b_, 0), y_ - 0.2, ' ' + unit.format(b_), va='center', fontsize=7.5)
    ax.axvline(0, color=GRAY, lw=1); ax.set_xlabel(lab); ax.grid(axis='y', visible=False); ax.legend(loc='lower right')
axes[0].set_yticks(yy); axes[0].set_yticklabels(top.group)
for t in axes[0].get_yticklabels():
    if t.get_text() in ('經濟狀況', '無業'): t.set_fontweight('bold')
fig.suptitle('置換特徵重要度：把某一特徵在測試集中隨機打亂，預測變差多少？', fontsize=12.5, fontweight='bold', y=1.0)
save(fig, 'fig13_feature_importance.png')

# ================= 準確率上限實驗：若額外知道承辦法官 =================
jcodes = df.judge_id.astype('category').cat.codes.to_numpy()   # 缺失 = -1
Xj = np.column_stack([X_tree, jcodes]).astype(np.float32)
hpj = {k: A['LGB_HP'][k] for k in ['num_leaves', 'learning_rate', 'min_child_samples', 'feature_fraction', 'bagging_fraction', 'lambda_l2']}
def lgb_j(obj, ytr, yva, extra={}):
    pr = {'objective': obj, 'verbose': -1, 'seed': 0, 'bagging_freq': 1, 'num_threads': 4, 'cat_smooth': 20, 'min_data_per_group': 20, **hpj, **extra}
    dtr = lgb.Dataset(Xj[tr], ytr, categorical_feature=[Xj.shape[1] - 1]); dva = lgb.Dataset(Xj[va], yva, categorical_feature=[Xj.shape[1] - 1])
    return lgb.train(pr, dtr, num_boost_round=3000, valid_sets=[dva], callbacks=[lgb.early_stopping(100, verbose=False)])
bj_r = lgb_j('regression', y_reg[tr], y_reg[va]); bj_c = lgb_j('multiclass', y_cls[tr], y_cls[va], {'num_class': 3})
JUDGE_CEIL = {'MAE_days': float(mean_absolute_error(yt_d, np.expm1(bj_r.predict(Xj[te])))), 'ACC': float(accuracy_score(y_cls[te], bj_c.predict(Xj[te]).argmax(1))),
              'base_MAE': results['M3 LightGBM（調參）']['MAE_days'], 'base_ACC': results['M3 LightGBM（調參）']['ACC']}
print('JUDGE_CEIL', JUDGE_CEIL)

# ================= 存檔 =================
OLS_COEF = dict(zip(['截距'] + FEAT_NAMES, np.round(A['LIN']['nocourt']['beta'][:len(FEAT_NAMES) + 1], 4).tolist()))
json.dump({'results': results, 'time_split': A['TIME_RESULT'], 'best': best_name, 'confusion': CM, 'ols_coef': OLS_COEF, 'compare': COMPARE, 'test_stats': TEST_STATS,
           'test_examples': show, 'best_hp': A['BEST_HP'], 'hp_top': A['hp_top'], 'n_hp': A['n_hp'], 'lgb_hp': A['LGB_HP'], 'ens_members': A['ENS'],
           'ann_nocourt': A['ANN_NOCOURT'], 'judge_ceiling': JUDGE_CEIL, 'ann_single': A['ANN_SINGLE'], 'inter_lambda': A['INTER_LAM'],
           'counterfactual': cf.round(3).to_dict('index'), 'r_cf_fe': r_cf_fe, 'pc1_corr': pc1_corr, 'per_court_mae': per_court.round(2).to_dict('index'),
           'importance': {r.group: round(r.ann_mae, 3) for r in IMP.itertuples()}, 'importance_full': IMP.round(4).to_dict('records'),
           'base_scores': {'ann': list(base_a), 'lgb': list(base_l)}, 'std_curves': STD_CURVES, 'actual_vs_pred': AVP_STATS, 'std_prison': STD_PRISON,
           'split': {'train': len(tr), 'val': len(va), 'test': len(te), 'time_train': A['TIME_RESULT']['n_train'], 'time_test': A['TIME_RESULT']['n_test']},
           'day_info': DAY_INFO, 'n_features': len(FEAT_NAMES), 'n_courts': len(COURTS), 'amount_norm': [A['la_mu'], A['la_sd']]},
          open(os.path.join(OUT, 'model_stats.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=lambda o: o.tolist() if hasattr(o, 'tolist') else str(o))
print('best', best_name, 'r_cf_fe', round(r_cf_fe, 3), 'compare', round(COMPARE['mae_diff'], 3), COMPARE['mae_diff_ci'])
print(IMP.sort_values('ann_mae', ascending=False).round(3).to_string())
