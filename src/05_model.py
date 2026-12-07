"""
05_model.py — 量刑預測模型（NumPy 線性迴歸 baseline + PyTorch 深度學習）

任務（多任務學習 multi-task）：
  (1) 迴歸：預測 log(1+刑度日數)
  (2) 分類：預測宣告刑種類（罰金 / 拘役 / 有期徒刑）
模型比較：
  M0 平均數 baseline
  M1 NumPy 線性迴歸（無法院）            M2 NumPy 線性迴歸（+法院 one-hot）
  M3 HistGradientBoosting（+法院，非深度學習對照組）
  M4 PyTorch ANN（無法院）                M5 PyTorch ANN + 法院 Embedding
  M6 PyTorch ANN + 法院 Embedding + 犯罪事實文字（字元 bigram EmbeddingBag）
"""
import os, json, time, zlib
import numpy as np
import pandas as pd
import torch, torch.nn as nn, torch.nn.functional as F
from sklearn.metrics import mean_absolute_error, r2_score, accuracy_score, f1_score, confusion_matrix
from sklearn.ensemble import HistGradientBoostingRegressor
from plotstyle import *

torch.manual_seed(42); np.random.seed(42)
torch.set_num_threads(4)
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output'); MOD = os.path.join(ROOT, 'models'); os.makedirs(MOD, exist_ok=True)
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)

# ---------------- 特徵工程（NumPy） ----------------
BIN = ['recidivist', 'recid_enhanced', 'prior_theft', 'clean_record', 'settled', 'returned', 'confess', 'joint',
       'foreigner', 'disability', 'elderly', 'supermarket', 'vehicle', 'cash', 'flag_simple']
FEAT_NAMES = ['log_amount', 'log_amount^2', 'year_c'] + BIN + ['src_total', 'src_items', 'src_main_gain']
la = df.log_amount.to_numpy(np.float32)
la_mu, la_sd = la.mean(), la.std()
z = (la - la_mu) / la_sd
year_c = (df.year.to_numpy(np.float32) - 2022.5) / 2.5
X = np.column_stack([z, z ** 2, year_c] + [df[c].astype(np.float32).to_numpy() for c in BIN] +
                    [(df.amount_src == k).to_numpy(np.float32) for k in ['total', 'items', 'main_gain']]).astype(np.float32)
COURTS = sorted(df.court.unique()); cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy()
y_reg = df.log_sent.to_numpy(np.float32)
y_cls = df.pen_class.to_numpy(np.int64)

# 文字特徵：犯罪事實前 600 字 → 字元 bigram → 雜湊到 2^17 個桶（hashing trick）
NB = 2 ** 17
def bigrams(s):
    s = ''.join(ch for ch in s if '一' <= ch <= '鿿')   # 只留中文字，去掉數字/符號
    return [zlib.crc32(s[i:i + 2].encode()) % NB for i in range(len(s) - 1)] or [0]
tok = [bigrams(s) for s in df.facts.fillna('')]

# ---------------- 切分：隨機 70/15/15 ----------------
rng = np.random.default_rng(42)
perm = rng.permutation(len(df))
n_tr, n_va = int(.7 * len(df)), int(.15 * len(df))
tr, va, te = perm[:n_tr], perm[n_tr:n_tr + n_va], perm[n_tr + n_va:]
mu, sd = X[tr].mean(0), X[tr].std(0) + 1e-6
Xs = (X - mu) / sd

results, preds = {}, {}
def evaluate(name, p_reg, p_cls=None, idx=None):
    idx = te if idx is None else idx
    yt = y_reg[idx]
    r = {'MAE_days': float(mean_absolute_error(np.expm1(yt), np.expm1(p_reg))),
         'MedAE_days': float(np.median(np.abs(np.expm1(yt) - np.expm1(p_reg)))),
         'RMSE_log': float(np.sqrt(np.mean((yt - p_reg) ** 2))), 'R2_log': float(r2_score(yt, p_reg))}
    if p_cls is not None:
        r['ACC'] = float(accuracy_score(y_cls[idx], p_cls)); r['F1_macro'] = float(f1_score(y_cls[idx], p_cls, average='macro'))
    results[name] = r; preds[name] = (p_reg, p_cls)
    print(f'{name:38s}', {k: round(v, 4) for k, v in r.items()}, flush=True)

# M0 平均數
evaluate('M0 平均數 baseline', np.full(len(te), y_reg[tr].mean()), np.full(len(te), np.bincount(y_cls[tr]).argmax()))

# M1/M2 NumPy 最小平方法（closed form：β = argmin ||Xβ − y||²）
def np_ols(A_tr, y, A_te, ridge=1e-3):
    A_tr = np.column_stack([np.ones(len(A_tr)), A_tr]); A_te = np.column_stack([np.ones(len(A_te)), A_te])
    beta = np.linalg.solve(A_tr.T @ A_tr + ridge * np.eye(A_tr.shape[1]), A_tr.T @ y)
    return A_te @ beta, beta
def softmax_reg(A_tr, y, A_te, epochs=300, lr=0.5):
    """NumPy 手刻多元邏輯斯迴歸（梯度下降），作為分類 baseline"""
    A_tr = np.column_stack([np.ones(len(A_tr)), A_tr]); A_te = np.column_stack([np.ones(len(A_te)), A_te])
    W = np.zeros((A_tr.shape[1], 3)); Y = np.eye(3)[y]
    for _ in range(epochs):
        P = np.exp(A_tr @ W - (A_tr @ W).max(1, keepdims=True)); P /= P.sum(1, keepdims=True)
        W -= lr * (A_tr.T @ (P - Y) / len(A_tr) + 1e-4 * W)
    softmax_reg.W = W
    return (A_te @ W).argmax(1)
onehot = np.eye(len(COURTS), dtype=np.float32)[cidx]
p, beta_ols = np_ols(Xs[tr], y_reg[tr], Xs[te]); evaluate('M1 線性迴歸 NumPy（無法院）', p, softmax_reg(Xs[tr], y_cls[tr], Xs[te]))
XC = np.column_stack([Xs, onehot[:, 1:]])
t_lin = time.time()
p, beta_lin2 = np_ols(XC[tr], y_reg[tr], XC[te]); evaluate('M2 線性迴歸 NumPy（+法院）', p, softmax_reg(XC[tr], y_cls[tr], XC[te])); W_lin2 = softmax_reg.W.copy()
LIN_SEC = time.time() - t_lin
OLS_COEF = dict(zip(['截距'] + FEAT_NAMES, beta_ols.round(4).tolist()))

# M3 梯度提升樹（對照組）
from sklearn.ensemble import HistGradientBoostingClassifier
XG = np.column_stack([X, cidx])
cat = [False] * X.shape[1] + [True]
gbr = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.06, categorical_features=cat, random_state=0).fit(XG[tr], y_reg[tr])
gbc = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.06, categorical_features=cat, random_state=0).fit(XG[tr], y_cls[tr])
evaluate('M3 梯度提升樹（+法院）', gbr.predict(XG[te]), gbc.predict(XG[te]))

# ---------------- PyTorch 模型 ----------------
class SentencingNet(nn.Module):
    """
    共享主幹 (shared trunk) + 兩個輸出頭：
        tabular 特徵 ─┐
        法院 Embedding ─┼─► concat ─► [Linear→BN→ReLU→Dropout] ×2 ─┬─► 迴歸頭：log 刑度
        文字 EmbeddingBag ┘                                       └─► 分類頭：刑種 3 類
    """
    def __init__(self, n_feat, n_court, use_court=True, use_text=False, d_court=4, d_text=32, hidden=(128, 64), p=0.2):
        super().__init__()
        self.use_court, self.use_text = use_court, use_text
        d_in = n_feat
        if use_court:
            self.court_emb = nn.Embedding(n_court, d_court); d_in += d_court
        if use_text:
            self.text_emb = nn.EmbeddingBag(NB, d_text, mode='mean'); d_in += d_text
        layers = []
        for h in hidden:
            layers += [nn.Linear(d_in, h), nn.BatchNorm1d(h), nn.ReLU(), nn.Dropout(p)]; d_in = h
        self.trunk = nn.Sequential(*layers)
        self.head_reg = nn.Linear(d_in, 1)
        self.head_cls = nn.Linear(d_in, 3)

    def forward(self, x, c=None, text=None, offsets=None):
        h = [x]
        if self.use_court: h.append(self.court_emb(c))
        if self.use_text: h.append(self.text_emb(text, offsets))
        h = self.trunk(torch.cat(h, 1))
        return self.head_reg(h).squeeze(1), self.head_cls(h)

Xt, Ct, Yr, Yc = torch.tensor(Xs), torch.tensor(cidx), torch.tensor(y_reg), torch.tensor(y_cls)
def batch_text(idx):
    toks = [tok[i] for i in idx]
    off = torch.tensor([0] + list(np.cumsum([len(t) for t in toks])[:-1]))
    return torch.tensor([b for t in toks for b in t]), off

def run(model, idx, train=False, opt=None, bs=256, lam=0.5):
    model.train(train)
    order = np.random.permutation(idx) if train else idx
    tot, out_r, out_c = 0.0, [], []
    for s in range(0, len(order), bs):
        b = order[s:s + bs]
        if train and len(b) < 2: continue
        tx, off = batch_text(b) if model.use_text else (None, None)
        with torch.set_grad_enabled(train):
            pr, pc = model(Xt[b], Ct[b], tx, off)
            loss = F.mse_loss(pr, Yr[b]) + lam * F.cross_entropy(pc, Yc[b])
            if train:
                opt.zero_grad(); loss.backward(); opt.step()
        tot += loss.item() * len(b)
        out_r.append(pr.detach()); out_c.append(pc.detach())
    return tot / len(order), torch.cat(out_r).numpy(), torch.cat(out_c).softmax(1).numpy()

def fit_eval_val(max_epochs=60, patience=6, lr=2e-3, **kw):
    """超參數搜尋用：只回傳最佳驗證集 loss（不碰測試集）"""
    torch.manual_seed(42); np.random.seed(42)
    model = SentencingNet(X.shape[1], len(COURTS), **kw)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    best, wait, ep = 1e9, 0, 0
    for ep in range(max_epochs):
        run(model, tr, True, opt); lva, _, _ = run(model, va)
        if lva < best - 1e-4: best, wait = lva, 0
        else:
            wait += 1
            if wait >= patience: break
    return best, ep + 1

def fit(name, max_epochs=80, patience=8, lr=2e-3, **kw):
    torch.manual_seed(42); np.random.seed(42)
    model = SentencingNet(X.shape[1], len(COURTS), **kw)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, factor=0.5, patience=3)
    best, wait, hist = 1e9, 0, []
    t0 = time.time()
    for ep in range(max_epochs):
        ltr, _, _ = run(model, tr, True, opt)
        lva, _, _ = run(model, va)
        sched.step(lva); hist.append((ltr, lva))
        if lva < best - 1e-4:
            best, wait = lva, 0; torch.save(model.state_dict(), os.path.join(MOD, f'{name.split()[0]}.pt'))
        else:
            wait += 1
            if wait >= patience: break
    model.load_state_dict(torch.load(os.path.join(MOD, f'{name.split()[0]}.pt')))
    _, pr, pc = run(model, te)
    evaluate(name, pr, pc.argmax(1))
    results[name].update({'epochs': len(hist), 'train_sec': round(time.time() - t0, 1),
                          'params': int(sum(p.numel() for p in model.parameters()))})
    return model, hist

# ---- ANN 超參數搜尋（以驗證集選模，測試集完全不參與） ----
import itertools
GRID = list(itertools.product([(64,), (128, 64), (256, 128, 64)], [0.1, 0.3], [1e-3, 3e-3], [4, 8]))
hp_rows = []
t0 = time.time()
for hidden, p_, lr_, dc in GRID:
    vl, ep = fit_eval_val(lr=lr_, use_court=True, hidden=hidden, p=p_, d_court=dc)
    hp_rows.append({'hidden': '-'.join(map(str, hidden)), 'dropout': p_, 'lr': lr_, 'd_court': dc, 'val_loss': vl, 'epochs': ep})
    print('HP', hp_rows[-1], flush=True)
HP = pd.DataFrame(hp_rows).sort_values('val_loss')
HP.to_csv(os.path.join(OUT, 'ann_hyperparam_search.csv'), index=False, encoding='utf-8-sig')
bh = HP.iloc[0]
BEST_HP = {'hidden': tuple(int(v) for v in bh.hidden.split('-')), 'p': float(bh.dropout), 'lr': float(bh.lr), 'd_court': int(bh.d_court)}
print('best HP', BEST_HP, 'search sec', time.time() - t0)

m4, h4 = fit('M4 ANN（無法院）', use_court=False, hidden=BEST_HP['hidden'], p=BEST_HP['p'], lr=BEST_HP['lr'])
m5, h5 = fit('M5 ANN + 法院 Embedding', use_court=True, hidden=BEST_HP['hidden'], p=BEST_HP['p'], lr=BEST_HP['lr'], d_court=BEST_HP['d_court'])
m6, h6 = fit('M6 ANN + 法院 Embedding + 文字', use_court=True, use_text=True, hidden=BEST_HP['hidden'], p=BEST_HP['p'], lr=BEST_HP['lr'], d_court=BEST_HP['d_court'])

# 時間外推測試：以 2019–2025 訓練、2026 測試（用最佳結構 M5 重新訓練）
te_time = np.where(df.year == 2026)[0]; rest = np.where(df.year < 2026)[0]
rest = rng.permutation(rest); tr_bak, va_bak, te_bak = tr, va, te
tr, va, te = rest[:int(.85 * len(rest))], rest[int(.85 * len(rest)):], te_time
results_bak = dict(results)
m5t, _ = fit('M5t 時間外推（2026測試）', use_court=True, hidden=BEST_HP['hidden'], p=BEST_HP['p'], lr=BEST_HP['lr'], d_court=BEST_HP['d_court'])
TIME_RESULT = results.pop('M5t 時間外推（2026測試）'); preds.pop('M5t 時間外推（2026測試）')
tr, va, te = tr_bak, va_bak, te_bak

# ---------------- 圖：模型比較 ----------------
R = pd.DataFrame(results).T
R.to_csv(os.path.join(OUT, 'model_results.csv'), encoding='utf-8-sig')
fig, axes = plt.subplots(1, 3, figsize=(15, 4.6), sharey=True)
names = list(R.index); yy = np.arange(len(names))[::-1]
cols = [GRAY, SERIES[0], SERIES[0], SERIES[2], SERIES[1], SERIES[1], SERIES[1]]
for ax, met, lab, fmt in [(axes[0], 'MAE_days', '測試集 MAE（日，越低越好）', '{:.1f}'), (axes[1], 'R2_log', '測試集 R²（log 刑度，越高越好）', '{:.3f}'),
                          (axes[2], 'ACC', '刑種分類準確率（越高越好）', '{:.1%}')]:
    ax.barh(yy, R[met], color=cols, height=0.62)
    for yi, v in zip(yy, R[met]): ax.text(v, yi, ' ' + fmt.format(v), va='center', fontsize=9)
    ax.set_title(lab, fontsize=11.5); ax.grid(axis='y', visible=False); ax.set_xlim(0, R[met].max() * 1.25)
axes[0].set_yticks(yy); axes[0].set_yticklabels(names)
fig.suptitle('測試集上的模型比較（灰=baseline、藍=NumPy 線性、綠=樹模型、橘=PyTorch ANN）', fontsize=12, y=1.02)
save(fig, 'fig09_model_compare.png')

# 訓練曲線
fig, ax = plt.subplots(figsize=(8, 4.2))
for (h, lab, c) in [(h4, 'M4 ANN 無法院', SERIES[2]), (h5, 'M5 ANN +法院', SERIES[0]), (h6, 'M6 ANN +法院+文字', SERIES[1])]:
    h = np.array(h); ep = np.arange(1, len(h) + 1)
    ax.plot(ep, h[:, 0], color=c, lw=1.5, ls='--', alpha=0.8); ax.plot(ep, h[:, 1], color=c, lw=2, label=lab)
ax.set_xlabel('Epoch'); ax.set_ylabel('Loss（MSE + 0.5×CrossEntropy）'); ax.set_title('ANN 訓練曲線（實線=驗證集、虛線=訓練集；early stopping）'); ax.legend()
save(fig, 'fig10_training_curves.png')

# 最佳模型：預測 vs 實際 & 混淆矩陣
best_name = R.drop(index=[n for n in R.index if n.startswith('M0')]).MAE_days.idxmin()
pr, pc = preds[best_name]
fig, axes = plt.subplots(1, 2, figsize=(12, 5))
ax = axes[0]
hb = ax.hexbin(y_reg[te], pr, gridsize=35, cmap=LinearSegmentedColormap.from_list('seq', BLUE_RAMP) if False else None, mincnt=1, bins='log') if False else None
from matplotlib.colors import LinearSegmentedColormap
hb = ax.hexbin(y_reg[te], pr, gridsize=35, cmap=LinearSegmentedColormap.from_list('seq', ['#eef5fe'] + BLUE_RAMP), mincnt=1, bins='log')
lim = [0, max(y_reg[te].max(), pr.max()) + 0.2]; ax.plot(lim, lim, color=SERIES[1], lw=1.5, ls='--')
tk = [1, 7, 30, 90, 180, 365, 730]; ax.set_xticks(np.log1p(tk)); ax.set_xticklabels(tk); ax.set_yticks(np.log1p(tk)); ax.set_yticklabels(tk)
ax.set_xlabel('實際刑度（日）'); ax.set_ylabel('預測刑度（日）'); ax.set_title(f'預測 vs 實際：{best_name}', fontsize=11.5)
fig.colorbar(hb, ax=ax, label='判決數（log）')
ax = axes[1]
cm = confusion_matrix(y_cls[te], pc, normalize='true')
ax.imshow(cm, cmap=LinearSegmentedColormap.from_list('seq', ['#ffffff'] + BLUE_RAMP), vmin=0, vmax=1)
labs = ['罰金', '拘役', '有期徒刑']
for i in range(3):
    for j in range(3): ax.text(j, i, f'{cm[i, j]:.0%}', ha='center', va='center', color='white' if cm[i, j] > .5 else TEXT, fontsize=12)
ax.set_xticks(range(3)); ax.set_xticklabels(labs); ax.set_yticks(range(3)); ax.set_yticklabels(labs); ax.grid(False)
ax.set_xlabel('預測刑種'); ax.set_ylabel('實際刑種'); ax.set_title('刑種分類混淆矩陣（列標準化）', fontsize=11.5)
save(fig, 'fig11_pred_vs_actual.png')
CM = confusion_matrix(y_cls[te], pc).tolist()


# ---------------- 測試集展示：ANN 預測 vs 實際 ----------------
ann_name = 'M6 ANN + 法院 Embedding + 文字' if results['M6 ANN + 法院 Embedding + 文字']['MAE_days'] < results['M5 ANN + 法院 Embedding']['MAE_days'] else 'M5 ANN + 法院 Embedding'
pr_a, pc_a = preds[ann_name]
err = np.expm1(pr_a) - np.expm1(y_reg[te])
TEST_STATS = {'ann': ann_name, 'within7': float((np.abs(err) <= 7).mean()), 'within15': float((np.abs(err) <= 15).mean()),
              'within30': float((np.abs(err) <= 30).mean()), 'mean_err': float(err.mean()), 'median_abs': float(np.median(np.abs(err))),
              'n_test': int(len(te))}
TEST_STATS['by_type_mae'] = {k: float(np.abs(err[y_cls[te] == i]).mean()) for i, k in enumerate(['罰金', '拘役', '有期徒刑'])}
fig, axes = plt.subplots(1, 2, figsize=(13, 4.5))
ax = axes[0]
ax.hist(np.clip(err, -120, 120), bins=60, color=SERIES[0], edgecolor='white', linewidth=0.5)
ax.axvline(0, color=TEXT, lw=1)
ax.set_xlabel('預測誤差（預測 − 實際，日；超過 ±120 截斷）'); ax.set_ylabel('測試案件數')
ax.set_title(f'ANN 測試集誤差分布（n={len(te):,}）', fontsize=11.5)
ax.text(0.98, 0.95, f'誤差 ±7 日內：{TEST_STATS["within7"]:.1%}\n誤差 ±15 日內：{TEST_STATS["within15"]:.1%}\n誤差 ±30 日內：{TEST_STATS["within30"]:.1%}',
        transform=ax.transAxes, ha='right', va='top', fontsize=10, bbox=dict(boxstyle='round', fc='white', ec='#dddddd'))
ax = axes[1]
d_te2 = df.iloc[te].assign(err=np.abs(err))
bb = pd.cut(d_te2.amount, [0, 300, 1000, 3000, 10000, 30000, np.inf], right=False, labels=['<300', '300–1千', '1千–3千', '3千–1萬', '1萬–3萬', '≥3萬'])
mae_b = d_te2.groupby(bb, observed=True).err.mean()
ax.bar(range(len(mae_b)), mae_b.values, color=SERIES[0], width=0.65)
for i, v in enumerate(mae_b.values): ax.text(i, v, f'{v:.1f}', ha='center', va='bottom', fontsize=9)
ax.set_xticks(range(len(mae_b))); ax.set_xticklabels(mae_b.index); ax.grid(axis='x', visible=False)
ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('MAE（日）'); ax.set_title('不同金額區間的測試集誤差', fontsize=11.5)
save(fig, 'fig23_test_error.png')
TEST_STATS['mae_by_amount'] = mae_b.round(2).to_dict()
# 隨機抽 12 筆測試案件
rs = np.random.default_rng(7).choice(len(te), 12, replace=False)
def fmt_sent(row):
    if row.pen_type == '有期徒刑': return f'有期徒刑{row.prison_m:.0f}月'
    if row.pen_type == '拘役': return f'拘役{row.detention_d:.0f}日'
    return f'罰金{row.fine:,.0f}元'
LABS = ['罰金', '拘役', '有期徒刑']
show = []
for k in rs:
    row = df.iloc[te[k]]
    show.append({'法院': row.court_name + '地院', '年度': int(row.year), '竊取金額(元)': f'{row.amount:,.0f}', '標的': row.item_cat,
                 '累犯': '是' if row.recidivist else '否', '和解': '是' if row.settled else '否',
                 '實際判決': fmt_sent(row), '實際(日)': round(float(row.sent_days), 1),
                 'ANN預測(日)': round(float(np.expm1(pr_a[k])), 1), 'ANN預測刑種': LABS[int(pc_a[k])]})
pd.DataFrame(show).to_csv(os.path.join(OUT, 'test_examples.csv'), index=False, encoding='utf-8-sig')
TEST_EXAMPLES = show


# ---------------- 線性迴歸 vs ANN：預測差異分析 ----------------
from scipy.stats import wilcoxon
LIN, ANN = 'M2 線性迴歸 NumPy（+法院）', ann_name
p_lin, c_lin = preds[LIN]; p_ann, c_ann = preds[ANN]
yt_d = np.expm1(y_reg[te]); e_lin = np.abs(np.expm1(p_lin) - yt_d); e_ann = np.abs(np.expm1(p_ann) - yt_d)
bs = np.random.default_rng(0)
boot = [np.mean(e_lin[i] - e_ann[i]) for i in (bs.integers(0, len(te), len(te)) for _ in range(2000))]
W = wilcoxon(e_lin, e_ann)
d_cmp = df.iloc[te].assign(e_lin=e_lin, e_ann=e_ann, p_lin=np.expm1(p_lin), p_ann=np.expm1(p_ann), gap=np.abs(np.expm1(p_lin) - np.expm1(p_ann)))
amtb = pd.cut(d_cmp.amount, [0, 300, 1000, 3000, 10000, 30000, np.inf], right=False, labels=['<300', '300–1千', '1千–3千', '3千–1萬', '1萬–3萬', '≥3萬'])
by_amt = d_cmp.groupby(amtb, observed=True)[['e_lin', 'e_ann']].mean()
by_type = d_cmp.groupby('pen_type')[['e_lin', 'e_ann']].mean()
by_court = d_cmp.groupby('court_name')[['e_lin', 'e_ann']].mean().assign(n=d_cmp.groupby('court_name').size())
by_recid = d_cmp.groupby('recidivist')[['e_lin', 'e_ann']].mean()
# 部分相依（Partial dependence）：只改變金額，其餘特徵維持測試集原樣，取平均預測
pd_grid = np.array([30, 100, 300, 1000, 3000, 10000, 30000, 100000, 300000], dtype=np.float32)
pdp_lin, pdp_ann = [], []
mdl = m6 if ANN.startswith('M6') else m5
mdl.eval()
with torch.no_grad():
    for a in pd_grid:
        zz = (np.log10(a) - la_mu) / la_sd
        Xm = Xs[te].copy(); Xm[:, 0] = (zz - mu[0]) / sd[0]; Xm[:, 1] = (zz ** 2 - mu[1]) / sd[1]
        A = np.column_stack([np.ones(len(te)), Xm, onehot[te][:, 1:]])
        pdp_lin.append(float(np.expm1(A @ beta_lin2).mean()))
        if mdl.use_text:
            outs = []
            for s0 in range(0, len(te), 512):
                b = te[s0:s0 + 512]; tx, off = batch_text(b)
                outs.append(mdl(torch.tensor(Xm[s0:s0 + 512]), Ct[b], tx, off)[0].numpy())
            pa = np.concatenate(outs)
        else:
            pa = mdl(torch.tensor(Xm), Ct[te])[0].numpy()
        pdp_ann.append(float(np.expm1(pa).mean()))
fig, axes = plt.subplots(2, 2, figsize=(13, 9.5))
ax = axes[0, 0]
from matplotlib.colors import LinearSegmentedColormap as LSC
hb = ax.hexbin(np.log1p(d_cmp.p_lin), np.log1p(d_cmp.p_ann), gridsize=35, cmap=LSC.from_list('seq', ['#eef5fe'] + BLUE_RAMP), mincnt=1, bins='log')
lim = [np.log1p(1), np.log1p(max(d_cmp.p_lin.max(), d_cmp.p_ann.max()))]; ax.plot(lim, lim, color=SERIES[1], ls='--', lw=1.5)
tk = [1, 7, 30, 90, 365]; ax.set_xticks(np.log1p(tk)); ax.set_xticklabels(tk); ax.set_yticks(np.log1p(tk)); ax.set_yticklabels(tk)
ax.set_xlabel('線性迴歸預測（日）'); ax.set_ylabel('ANN 預測（日）')
r_pred = float(np.corrcoef(p_lin, p_ann)[0, 1])
ax.set_title(f'兩模型對同一案件的預測（相關係數 r = {r_pred:.3f}）', fontsize=11.5)
ax = axes[0, 1]
x = np.arange(len(by_amt))
ax.bar(x - 0.2, by_amt.e_lin, width=0.38, color=SERIES[0], label='線性迴歸')
ax.bar(x + 0.2, by_amt.e_ann, width=0.38, color=SERIES[1], label='ANN')
for xi, a_, b_ in zip(x, by_amt.e_lin, by_amt.e_ann):
    ax.text(xi - 0.2, a_, f'{a_:.0f}', ha='center', va='bottom', fontsize=8); ax.text(xi + 0.2, b_, f'{b_:.0f}', ha='center', va='bottom', fontsize=8)
ax.set_xticks(x); ax.set_xticklabels(by_amt.index); ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('MAE（日）')
ax.set_title('各金額區間的測試集誤差', fontsize=11.5); ax.legend(); ax.grid(axis='x', visible=False)
ax = axes[1, 0]
ax.plot(pd_grid, pdp_lin, marker='o', ms=7, color=SERIES[0], label='線性迴歸（log 金額 + 平方項）')
ax.plot(pd_grid, pdp_ann, marker='s', ms=7, color=SERIES[1], label='ANN')
ax.set_xscale('log'); ax.set_xticks(pd_grid); ax.set_xticklabels(['30', '100', '300', '1千', '3千', '1萬', '3萬', '10萬', '30萬'])
ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('平均預測刑度（日）'); ax.legend(loc='upper left')
ax.set_title('部分相依圖：兩模型學到的「金額 → 刑度」曲線', fontsize=11.5)
ax = axes[1, 1]
lab3 = ['罰金', '拘役', '有期徒刑']
bt = by_type.reindex(lab3); x = np.arange(3)
ax.bar(x - 0.2, bt.e_lin, width=0.38, color=SERIES[0], label='線性迴歸')
ax.bar(x + 0.2, bt.e_ann, width=0.38, color=SERIES[1], label='ANN')
for xi, a_, b_ in zip(x, bt.e_lin, bt.e_ann):
    ax.text(xi - 0.2, a_, f'{a_:.1f}', ha='center', va='bottom', fontsize=8.5); ax.text(xi + 0.2, b_, f'{b_:.1f}', ha='center', va='bottom', fontsize=8.5)
ax.set_xticks(x); ax.set_xticklabels(lab3); ax.set_ylabel('MAE（日）'); ax.set_title('依實際刑種分組的誤差', fontsize=11.5); ax.legend(); ax.grid(axis='x', visible=False)
fig.suptitle(f'線性迴歸 vs {ANN.split(" ", 1)[1]}：測試集預測差異', fontsize=13, fontweight='bold', y=1.0)
save(fig, 'fig24_lin_vs_ann.png')
# 兩模型分類混淆矩陣
fig, axes = plt.subplots(1, 2, figsize=(11, 4.4))
for ax, (nm_, cc) in zip(axes, [('線性（softmax 迴歸）', c_lin), ('ANN', c_ann)]):
    cm = confusion_matrix(y_cls[te], cc, normalize='true')
    ax.imshow(cm, cmap=LSC.from_list('seq', ['#ffffff'] + BLUE_RAMP), vmin=0, vmax=1)
    for i in range(3):
        for j in range(3): ax.text(j, i, f'{cm[i, j]:.0%}', ha='center', va='center', color='white' if cm[i, j] > .5 else TEXT, fontsize=12)
    ax.set_xticks(range(3)); ax.set_xticklabels(lab3); ax.set_yticks(range(3)); ax.set_yticklabels(lab3); ax.grid(False)
    ax.set_xlabel('預測刑種'); ax.set_ylabel('實際刑種'); ax.set_title(f'{nm_}：準確率 {accuracy_score(y_cls[te], cc):.1%}', fontsize=11.5)
save(fig, 'fig25_cm_lin_vs_ann.png')
# 兩者預測差距最大的案件特徵
top_gap = d_cmp.nlargest(max(20, len(d_cmp) // 20), 'gap')
COMPARE = {'lin': LIN, 'ann': ANN, 'mae_lin': float(e_lin.mean()), 'mae_ann': float(e_ann.mean()),
           'mae_diff': float(np.mean(e_lin - e_ann)), 'mae_diff_ci': [float(np.percentile(boot, 2.5)), float(np.percentile(boot, 97.5))],
           'wilcoxon_p': float(W.pvalue), 'ann_better_share': float((e_ann < e_lin).mean()), 'r_pred': r_pred,
           'by_amount': by_amt.round(2).to_dict('index'), 'by_type': by_type.round(2).to_dict('index'),
           'by_recid': {('累犯' if k else '非累犯'): v for k, v in by_recid.round(2).to_dict('index').items()},
           'by_court': by_court.round(2).to_dict('index'), 'pdp_grid': pd_grid.tolist(), 'pdp_lin': pdp_lin, 'pdp_ann': pdp_ann,
           'acc_lin': float(accuracy_score(y_cls[te], c_lin)), 'acc_ann': float(accuracy_score(y_cls[te], c_ann)),
           'f1_lin': float(f1_score(y_cls[te], c_lin, average='macro')), 'f1_ann': float(f1_score(y_cls[te], c_ann, average='macro')),
           'params_lin': int(len(beta_lin2)), 'params_ann': int(results[ANN].get('params', 0)), 'sec_lin': LIN_SEC, 'sec_ann': results[ANN].get('train_sec'),
           'gap_profile': {'amount_median_all': float(d_cmp.amount.median()), 'amount_median_gap': float(top_gap.amount.median()),
                           'recid_all': float(d_cmp.recidivist.mean()), 'recid_gap': float(top_gap.recidivist.mean()),
                           'prison_all': float((d_cmp.pen_class == 2).mean()), 'prison_gap': float((top_gap.pen_class == 2).mean())}}
print('COMPARE', {k: COMPARE[k] for k in ['mae_lin', 'mae_ann', 'mae_diff', 'mae_diff_ci', 'wilcoxon_p', 'ann_better_share', 'r_pred']})

# ---------------- 用模型做「各法院對比」 ----------------
# (a) 反事實模擬：把全部測試案件「假裝」送到每一個法院，看模型預測的平均刑度
model = m5; model.eval()
names_map = df.drop_duplicates('court').set_index('court')[['court_name', 'region']]
cf = {}
with torch.no_grad():
    for i, c in enumerate(COURTS):
        pr_c, pc_c = model(Xt[te], torch.full((len(te),), i, dtype=torch.long))
        p = pc_c.softmax(1).numpy()
        cf[c] = {'pred_days': float(np.expm1(pr_c.numpy()).mean()), 'p_fine': float(p[:, 0].mean()), 'p_prison': float(p[:, 2].mean())}
cf = pd.DataFrame(cf).T.join(names_map)
cf = cf[cf.index.map(lambda c: (df.court == c).sum() >= 100)]   # 只比較樣本 ≥100 筆的法院
cf['index'] = cf.pred_days / cf.pred_days.mean() * 100
fe = pd.read_csv(os.path.join(OUT, 'court_effects.csv'), index_col=0)
cf = cf.join(fe[['pct', 'n']])
cf = cf.sort_values('index')
cf.to_csv(os.path.join(OUT, 'court_counterfactual.csv'), encoding='utf-8-sig')
fig, axes = plt.subplots(1, 2, figsize=(14, 7), gridspec_kw={'width_ratios': [1.3, 1]})
ax = axes[0]; yy = np.arange(len(cf))
ax.axvline(100, color=GRAY, lw=1)
ax.barh(yy, cf['index'] - 100, left=100, color=[REGION_COLORS[r] for r in cf.region], height=0.62)
for yi, (v, d) in enumerate(zip(cf['index'], cf.pred_days)): ax.text(v + (1 if v >= 100 else -1), yi, f'{v:.0f}（{d:.0f}日）', va='center', ha='left' if v >= 100 else 'right', fontsize=8.5)
ax.set_yticks(yy); ax.set_yticklabels(cf.court_name + '地院'); ax.grid(axis='y', visible=False)
ax.set_xlabel('量刑指數（全國平均=100）'); ax.set_title('反事實模擬：同一批案件送到不同地院，模型預測的平均刑度', fontsize=11.5)
lo, hi = cf['index'].min(), cf['index'].max(); ax.set_xlim(lo - (hi - lo) * 0.35, hi + (hi - lo) * 0.35)
from matplotlib.lines import Line2D
ax.legend(handles=[Line2D([], [], marker='s', color=REGION_COLORS[r], lw=0, ms=9, label=r) for r in REGION_ORDER if r in set(cf.region)], loc='lower right', title='區域')
# (b) 法院 Embedding 視覺化（PCA 到 2 維，NumPy SVD）
BIGC = [c for c in COURTS if (df.court == c).sum() >= 100]
E = model.court_emb.weight.detach().numpy()[[COURTS.index(c) for c in BIGC]]
Ec = E - E.mean(0); U, Sv, Vt = np.linalg.svd(Ec, full_matrices=False); P2 = Ec @ Vt[:2].T
ax = axes[1]
for i, c in enumerate(BIGC):
    r = names_map.loc[c, 'region']
    ax.scatter(P2[i, 0], P2[i, 1], s=90, color=REGION_COLORS[r], edgecolor='white', linewidth=1.5, zorder=3)
    ax.annotate(names_map.loc[c, 'court_name'], (P2[i, 0], P2[i, 1]), xytext=(5, 4), textcoords='offset points', fontsize=9.5)
ax.set_xlabel(f'PC1（解釋 {Sv[0]**2/np.sum(Sv**2):.0%} 變異）'); ax.set_ylabel(f'PC2（解釋 {Sv[1]**2/np.sum(Sv**2):.0%} 變異）')
ax.set_title('法院 Embedding 的 PCA 投影（距離近=量刑風格相近）', fontsize=11.5)
save(fig, 'fig12_court_model_compare.png')

# (c) 標準被告模擬：非累犯、無前科紀錄、坦承、未和解、未發還、簡易程序、2024 年；只改變「金額」與「法院」
grid = np.array([50, 100, 300, 1000, 3000, 10000, 30000, 100000], dtype=np.float32)
base_feat = {n: 0.0 for n in FEAT_NAMES}
base_feat.update({'confess': 1.0, 'flag_simple': 1.0, 'src_items': 1.0, 'year_c': (2024 - 2022.5) / 2.5})
curves = {}
with torch.no_grad():
    for i, c in enumerate(COURTS):
        rows = []
        for a in grid:
            f = dict(base_feat); zz = (np.log10(a) - la_mu) / la_sd
            f['log_amount'] = zz; f['log_amount^2'] = zz ** 2
            rows.append([f[n] for n in FEAT_NAMES])
        xx = (np.array(rows, dtype=np.float32) - mu) / sd
        pr_c, pc_c = model(torch.tensor(xx), torch.full((len(grid),), i, dtype=torch.long))
        curves[c] = {'days': np.expm1(pr_c.numpy()).tolist(), 'p_prison': pc_c.softmax(1)[:, 2].numpy().tolist(), 'p_fine': pc_c.softmax(1)[:, 0].numpy().tolist()}
big_courts = [c for c in COURTS if (df.court == c).sum() >= 100]
D = pd.DataFrame({c: curves[c]['days'] for c in big_courts}, index=grid)
fig, axes = plt.subplots(1, 2, figsize=(14, 5))
ax = axes[0]
k_at = list(grid).index(10000)
lo_c, hi_c = D.iloc[k_at].idxmin(), D.iloc[k_at].idxmax()
for c in big_courts:
    if c in (lo_c, hi_c): continue
    ax.plot(grid, D[c], color='#cfcfcf', lw=1.2, zorder=1)
ax.plot(grid, D.mean(axis=1), color=TEXT, lw=2.2, ls='--', label='各院平均', zorder=2)
for c, col in [(hi_c, SERIES[1]), (lo_c, SERIES[0])]:
    ax.plot(grid, D[c], color=col, lw=2.5, marker='o', ms=6, label=names_map.loc[c, 'court_name'] + '地院', zorder=3)
    ax.text(grid[-1] * 1.15, D[c].iloc[-1], names_map.loc[c, 'court_name'], color=TEXT, va='center', fontsize=10)
ax.set_xscale('log'); ax.set_xticks(grid); ax.set_xticklabels(['50', '100', '300', '1千', '3千', '1萬', '3萬', '10萬'])
ax.set_xlabel('竊取金額（元）'); ax.set_ylabel('模型預測刑度（日）'); ax.legend(loc='upper left')
ax.set_title('標準被告（初犯、坦承、未和解）：金額 × 法院 → 預測刑度', fontsize=11.5)
ax = axes[1]
tbl = D.loc[[1000.0, 10000.0]].T
tbl = tbl.assign(name=names_map.court_name.reindex(tbl.index)).sort_values(10000.0)
yy = np.arange(len(tbl))
ax.barh(yy + 0.2, tbl[10000.0], height=0.38, color=SERIES[0], label='偷 1 萬元')
ax.barh(yy - 0.2, tbl[1000.0], height=0.38, color=SERIES[2], label='偷 1 千元')
for y_, a_, b_ in zip(yy, tbl[1000.0], tbl[10000.0]):
    ax.text(b_, y_ + 0.2, f' {b_:.0f}', va='center', fontsize=8); ax.text(a_, y_ - 0.2, f' {a_:.0f}', va='center', fontsize=8)
ax.set_yticks(yy); ax.set_yticklabels(tbl.name + '地院'); ax.grid(axis='y', visible=False); ax.legend(loc='lower right')
ax.set_xlabel('模型預測刑度（日）'); ax.set_title('同一位標準被告，在各地院的預測刑度', fontsize=11.5)
save(fig, 'fig22_model_same_amount.png')
STD_CURVES = {names_map.loc[c, 'court_name']: {str(int(g)): round(v, 1) for g, v in zip(grid, curves[c]['days'])} for c in big_courts}
STD_PRISON = {names_map.loc[c, 'court_name']: {str(int(g)): round(v, 3) for g, v in zip(grid, curves[c]['p_prison'])} for c in big_courts}

r_cf_fe = float(np.corrcoef(cf['index'], cf.pct)[0, 1])
pc1_corr = float(abs(np.corrcoef(P2[:, 0], cf.reindex(BIGC)['index'])[0, 1]))

# 各法院預測誤差
d_te = df.iloc[te].assign(err=np.abs(np.expm1(y_reg[te]) - np.expm1(preds['M5 ANN + 法院 Embedding'][0])))
per_court = d_te.groupby('court_name').agg(n=('err', 'size'), MAE=('err', 'mean')).sort_values('MAE')
per_court.to_csv(os.path.join(OUT, 'per_court_mae.csv'), encoding='utf-8-sig')

# 特徵重要性：置換重要度 (permutation importance) on M5
base = results['M5 ANN + 法院 Embedding']['MAE_days']
imp = {}
with torch.no_grad():
    for j, fn in enumerate(FEAT_NAMES):
        Xp = Xt[te].clone(); Xp[:, j] = Xp[torch.randperm(len(te)), j]
        if fn == 'log_amount':
            Xp[:, 1] = Xt[te][:, 1][torch.randperm(len(te))]  # 平方項一起打亂
        pr_p, _ = model(Xp, Ct[te])
        imp[fn] = float(mean_absolute_error(np.expm1(y_reg[te]), np.expm1(pr_p.numpy())) - base)
    pr_p, _ = model(Xt[te], Ct[te][torch.randperm(len(te))]); imp['court(法院)'] = float(mean_absolute_error(np.expm1(y_reg[te]), np.expm1(pr_p.numpy())) - base)
imp.pop('log_amount^2', None)
LAB = {'log_amount': '竊取金額', 'year_c': '判決年度', 'recidivist': '累犯', 'recid_enhanced': '累犯加重', 'prior_theft': '竊盜前科',
       'clean_record': '素行良好', 'settled': '和解/賠償', 'returned': '贓物發還', 'confess': '坦承犯行', 'joint': '共同犯罪',
       'foreigner': '外國人', 'disability': '身心障礙', 'elderly': '高齡', 'supermarket': '商店/超商', 'vehicle': '交通工具',
       'cash': '現金/錢包', 'flag_simple': '簡易程序', 'src_total': '金額來源:總計', 'src_items': '金額來源:逐項',
       'src_main_gain': '金額來源:主文', 'court(法院)': '審理法院'}
imp_s = pd.Series(imp).rename(LAB).sort_values()
imp_s = imp_s[imp_s.index.isin(imp_s.tail(14).index)]
fig, ax = plt.subplots(figsize=(8, 5.2))
ax.barh(range(len(imp_s)), imp_s.values, color=[SERIES[1] if k == '審理法院' else SERIES[0] for k in imp_s.index], height=0.62)
for i, v in enumerate(imp_s.values): ax.text(v, i, f' +{v:.2f}', va='center', fontsize=9)
ax.set_yticks(range(len(imp_s))); ax.set_yticklabels(imp_s.index); ax.grid(axis='y', visible=False)
ax.set_xlabel('打亂該特徵後 MAE 增加（日）'); ax.set_title('置換特徵重要度（M5 模型，前 14 名）')
save(fig, 'fig13_feature_importance.png')

json.dump({'results': results, 'time_split': TIME_RESULT, 'best': best_name, 'confusion': CM, 'ols_coef': OLS_COEF,
           'counterfactual': cf.round(3).to_dict('index'), 'r_cf_fe': r_cf_fe, 'pc1_corr': pc1_corr,
           'per_court_mae': per_court.round(2).to_dict('index'), 'importance': {k: round(v, 3) for k, v in pd.Series(imp).rename(LAB).items()},
           'split': {'train': len(tr), 'val': len(va), 'test': len(te), 'time_train': int((df.year < 2026).sum()), 'time_test': int((df.year == 2026).sum())},
           'compare': COMPARE, 'test_stats': TEST_STATS, 'test_examples': TEST_EXAMPLES, 'best_hp': {k: (list(v) if isinstance(v, tuple) else v) for k, v in BEST_HP.items()}, 'hp_top': HP.head(8).to_dict('records'), 'n_hp': len(HP), 'std_curves': STD_CURVES, 'std_prison': STD_PRISON, 'n_features': X.shape[1], 'n_courts': len(COURTS), 'amount_norm': [float(la_mu), float(la_sd)]},
          open(os.path.join(OUT, 'model_stats.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('best', best_name, 'r_cf_fe', r_cf_fe, 'time', TIME_RESULT)


# ---------------- 匯出網頁版模型（docs/model.json）----------------
def _t(x): return np.round(x.detach().numpy() if hasattr(x, 'detach') else np.asarray(x), 6).tolist()
sd5 = m5.state_dict()
layers = []
k = 0
while f'trunk.{k}.weight' in sd5:
    layers.append({'W': _t(sd5[f'trunk.{k}.weight']), 'b': _t(sd5[f'trunk.{k}.bias']),
                   'bn_w': _t(sd5[f'trunk.{k+1}.weight']), 'bn_b': _t(sd5[f'trunk.{k+1}.bias']),
                   'bn_mean': _t(sd5[f'trunk.{k+1}.running_mean']), 'bn_var': _t(sd5[f'trunk.{k+1}.running_var'])})
    k += 4
res_ann = y_reg[te] - preds['M5 ANN + 法院 Embedding'][0]; res_lin = y_reg[te] - preds['M2 線性迴歸 NumPy（+法院）'][0]
WEB = {'feat_names': FEAT_NAMES, 'bin': BIN, 'la_mu': float(la_mu), 'la_sd': float(la_sd), 'year_center': 2022.5, 'year_scale': 2.5,
       'mu': _t(mu), 'sd': _t(sd), 'courts': COURTS,
       'court_names': [names_map.loc[c, 'court_name'] for c in COURTS], 'court_regions': [names_map.loc[c, 'region'] for c in COURTS],
       'court_n': [int((df.court == c).sum()) for c in COURTS],
       'linear': {'beta': _t(beta_lin2), 'W_cls': _t(W_lin2), 'res_q': _t(np.quantile(res_lin, [0.1, 0.25, 0.75, 0.9]))},
       'ann': {'emb': _t(sd5['court_emb.weight']), 'layers': layers, 'reg_W': _t(sd5['head_reg.weight']), 'reg_b': _t(sd5['head_reg.bias']),
               'cls_W': _t(sd5['head_cls.weight']), 'cls_b': _t(sd5['head_cls.bias']), 'res_q': _t(np.quantile(res_ann, [0.1, 0.25, 0.75, 0.9]))},
       'metrics': {'linear': results['M2 線性迴歸 NumPy（+法院）'], 'ann': results['M5 ANN + 法院 Embedding']},
       'n_train': int(len(tr)), 'n_test': int(len(te)), 'n_total': int(len(df))}
# 驗證用：幾筆測試案件的 Python 預測值，供 JS 實作比對
chk = te[:5]
with torch.no_grad():
    pa = m5(Xt[chk], Ct[chk]); 
WEB['check'] = [{'x_raw': _t(X[i]), 'court': int(cidx[i]), 'ann_reg': float(pa[0][j]), 'ann_prob': _t(pa[1][j].softmax(0)),
                 'lin_reg': float(np.concatenate([[1], Xs[i], onehot[i][1:]]) @ beta_lin2)} for j, i in enumerate(chk)]
os.makedirs(os.path.join(ROOT, 'docs'), exist_ok=True)
json.dump(WEB, open(os.path.join(ROOT, 'docs', 'model.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('exported docs/model.json')
