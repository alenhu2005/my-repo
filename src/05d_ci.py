"""
05d_ci.py — 估計「平均刑度」的 95% 信賴區間（網頁版使用）

- 線性迴歸（M2）、交互作用迴歸（M3）：解析解，Var(x'β) = x' Σ x，Σ = σ²(A'A + λI)⁻¹
- 其他模型：bootstrap（重抽訓練資料 B=20 次、固定超參數重新訓練），計算 300 筆測試案件預測值（log 尺度）的標準差，
  檢查發現這些模型的標準誤與線性迴歸的標準誤幾乎不相關（不隨案件條件同步變化），
  因此網頁以各模型 bootstrap 標準誤（log 尺度）的中位數作為固定值：CI = 預測值 ×/÷ exp(1.96·SE)。
  ANN 集成平均了 5 個亂數種子，種子造成的變異會被抵消，故自單一 ANN 的 bootstrap 變異中扣除 (1 − 1/5) 的種子變異。
結果寫入 models/ci.pkl，由 05c 匯出到 docs/model.json。
"""
import os, pickle, time, itertools
import numpy as np, pandas as pd
import torch, torch.nn as nn, torch.nn.functional as F
import lightgbm as lgb
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.neighbors import KNeighborsRegressor

torch.set_num_threads(4)
ROOT = os.path.join(os.path.dirname(__file__), '..'); MOD = os.path.join(ROOT, 'models')
A = pickle.load(open(os.path.join(MOD, 'artifacts.pkl'), 'rb'))
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
BIN, SRC, ECON, ITEMS, COURTS = A['BIN'], A['SRC'], A['ECON'], A['ITEMS'], A['COURTS']
tr, va, te = A['tr'], A['va'], A['te']
la = df.log_amount.to_numpy(np.float64); z = (la - A['la_mu']) / A['la_sd']
X = np.column_stack([z, z ** 2] + [df[c].astype(float).to_numpy() for c in BIN] + [(df.amount_src == s).to_numpy(float) for s in SRC] +
                    [(df.econ == e).to_numpy(float) for e in ECON] + [(df.item_cat == i).to_numpy(float) for i in ITEMS]).astype(np.float32)
cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy(); C1 = np.eye(len(COURTS), dtype=np.float32)[cidx]
Xs = ((X - A['mu']) / A['sd']).astype(np.float32); X_tree = np.column_stack([X, C1]).astype(np.float32)
y = df.log_sent.to_numpy(np.float64); yc = df.pen_class.to_numpy()
EV = te[:300]; B = 20; T0 = time.time()

# ---- 解析標準誤 ----
def design_lin(Xs_, C1_): return np.column_stack([np.ones(len(Xs_)), Xs_, C1_[:, 1:]]).astype(np.float64)
def design_inter(Xs_, C1_):
    zc = Xs_[:, [0]]
    return np.column_stack([np.ones(len(Xs_)), Xs_, C1_[:, 1:]] + [Xs_[:, [i]] * Xs_[:, [j]] for i, j in A['PAIRS']] + [zc * Xs_[:, A['N_CORE']:]] + [zc * C1_[:, 1:]]).astype(np.float64)
def cov_of(D, beta, lam):
    res = y[tr] - D[tr] @ beta; s2 = res @ res / (len(tr) - D.shape[1])
    return s2 * np.linalg.inv(D[tr].T @ D[tr] + lam * np.eye(D.shape[1]))
Dl, Di = design_lin(Xs, C1), design_inter(Xs, C1)
cov_lin = cov_of(Dl, A['LIN']['M2 線性迴歸（含法院）']['beta'], 1e-3)
cov_int = cov_of(Di, A['beta_i'], A['INTER_LAM'])
se_lin = np.sqrt(np.einsum('ij,jk,ik->i', Dl[EV], cov_lin, Dl[EV]))
se_int = np.sqrt(np.einsum('ij,jk,ik->i', Di[EV], cov_int, Di[EV]))

# ---- bootstrap ----
class Net(nn.Module):
    def __init__(self, hp):
        super().__init__(); self.emb = nn.Embedding(len(COURTS), hp['d_court']); d = X.shape[1] + hp['d_court']; L = []
        for h in hp['hidden']: L += [nn.Linear(d, h), nn.BatchNorm1d(h), nn.ReLU(), nn.Dropout(hp['dropout'])]; d = h
        self.trunk = nn.Sequential(*L); self.r = nn.Linear(d, 1); self.c = nn.Linear(d, 3)
    def forward(self, x, c):
        h = self.trunk(torch.cat([x, self.emb(c)], 1)); return self.r(h).squeeze(1), self.c(h)
def train_ann(idx, seed):
    hp = A['BEST_HP']; torch.manual_seed(seed); np.random.seed(seed); m = Net(hp)
    opt = torch.optim.AdamW(m.parameters(), lr=hp['lr'], weight_decay=hp['wd'])
    Xt, Ct, Yr, Yc = torch.tensor(Xs), torch.tensor(cidx), torch.tensor(y, dtype=torch.float32), torch.tensor(yc)
    best, wait, state = 1e9, 0, None
    for ep in range(60):
        m.train(); order = np.random.permutation(idx)
        for s in range(0, len(order), hp['batch']):
            b = order[s:s + hp['batch']]
            if len(b) < 2: continue
            pr, pc = m(Xt[b], Ct[b]); loss = F.mse_loss(pr, Yr[b]) + hp['lam'] * F.cross_entropy(pc, Yc[b])
            opt.zero_grad(); loss.backward(); opt.step()
        m.eval()
        with torch.no_grad():
            pr, pc = m(Xt[va], Ct[va]); lv = (F.mse_loss(pr, Yr[va]) + 0.5 * F.cross_entropy(pc, Yc[va])).item()
        if lv < best - 1e-4: best, wait, state = lv, 0, {k: v.clone() for k, v in m.state_dict().items()}
        else:
            wait += 1
            if wait >= 8: break
    m.load_state_dict(state); m.eval()
    with torch.no_grad(): return m(Xt[EV], Ct[EV])[0].numpy()
lgb_hp = {k: A['LGB_HP'][k] for k in ['num_leaves', 'learning_rate', 'min_child_samples', 'feature_fraction', 'bagging_fraction', 'lambda_l2']}
boot = {k: [] for k in ['lin', 'inter', 'knn', 'rf', 'hgb', 'lgb', 'ann']}
rng = np.random.default_rng(123)
for b in range(B):
    idx = rng.choice(tr, len(tr), replace=True)
    bl = np.linalg.solve(Dl[idx].T @ Dl[idx] + 1e-3 * np.eye(Dl.shape[1]), Dl[idx].T @ y[idx]); boot['lin'].append(Dl[EV] @ bl)
    bi = np.linalg.solve(Di[idx].T @ Di[idx] + A['INTER_LAM'] * np.eye(Di.shape[1]), Di[idx].T @ y[idx]); boot['inter'].append(Di[EV] @ bi)
    V = np.column_stack([Xs, C1]); boot['knn'].append(KNeighborsRegressor(n_neighbors=A['KNN_K'], n_jobs=4).fit(V[idx], y[idx]).predict(V[EV]))
    boot['rf'].append(RandomForestRegressor(n_estimators=60, max_leaf_nodes=512, min_samples_leaf=A['results']['M5 隨機森林']['min_samples_leaf'], max_features=0.5, n_jobs=4, random_state=b).fit(X_tree[idx], y[idx]).predict(X_tree[EV]))
    boot['hgb'].append(HistGradientBoostingRegressor(max_iter=400, learning_rate=0.06, max_leaf_nodes=31, random_state=b, early_stopping=False).fit(X_tree[idx], y[idx]).predict(X_tree[EV]))
    boot['lgb'].append(lgb.train({'objective': 'regression', 'verbose': -1, 'seed': b, 'bagging_freq': 1, 'num_threads': 4, **lgb_hp}, lgb.Dataset(X_tree[idx], y[idx]),
                                 num_boost_round=int(A['results']['M7 LightGBM（調參）']['rounds_reg'])).predict(X_tree[EV]))
    boot['ann'].append(train_ann(idx, 100 + b))
    print(f'boot {b + 1}/{B}  {time.time() - T0:.0f}s', flush=True)
SE = {k: np.std(np.array(v), axis=0, ddof=1) for k, v in boot.items()}
# 種子變異：原本 5 個 ANN（同一份訓練資料、不同種子）在評估點上的預測變異
seed_preds = []
for sd_ in [42, 1, 2, 3, 4]:
    m = Net(A['BEST_HP']); st = torch.load(os.path.join(MOD, f'ann_seed{sd_}.pt'))
    m.load_state_dict({k.replace('court_emb', 'emb').replace('head_reg', 'r').replace('head_cls', 'c'): v for k, v in st.items()}); m.eval()
    with torch.no_grad(): seed_preds.append(m(torch.tensor(Xs[EV]), torch.tensor(cidx[EV]))[0].numpy())
seed_var = np.var(np.array(seed_preds), axis=0, ddof=1)
SE['ann_ens'] = np.sqrt(np.maximum(SE['ann'] ** 2 - seed_var * (1 - 1 / 5), 1e-6))
ens = A['ENS']; comp = {'M7 LightGBM（調參）': 'lgb', 'M9 ANN 集成（5 個模型）': 'ann', 'M6 梯度提升樹（HistGB）': 'hgb', 'M8 ANN（調參）': 'ann',
                       'M5 隨機森林': 'rf', 'M4 k 近鄰（k-NN）': 'knn', 'M3 交互作用迴歸': 'inter'}
ens_draws = np.mean([np.array(boot[comp[n]]) for n in ens], axis=0)
n_ann = sum(comp[n] == 'ann' for n in ens)
SE['ens'] = np.sqrt(np.maximum(np.var(ens_draws, axis=0, ddof=1) - (n_ann / len(ens)) ** 2 * seed_var * (1 - 1 / 5), 1e-6))
K, QUAL = {}, {}
for name, key in [('M4 k 近鄰（k-NN）', 'knn'), ('M5 隨機森林', 'rf'), ('M6 梯度提升樹（HistGB）', 'hgb'), ('M7 LightGBM（調參）', 'lgb'),
                  ('M8 ANN（調參）', 'ann'), ('M9 ANN 集成（5 個模型）', 'ann_ens'), ('M11 綜合集成', 'ens')]:
    c = float(np.median(SE[key])); K[name] = c
    QUAL[name] = {'se_log': c, 'ci_halfwidth_pct': float(np.expm1(1.96 * c) * 100), 'corr_with_linear_se': float(np.corrcoef(SE[key], se_lin)[0, 1]),
                  'median_abs_rel_err_const': float(np.median(np.abs(c - SE[key]) / SE[key]))}
QUAL['M2 線性迴歸（含法院）'] = {'analytic_vs_boot_ratio': float(np.median(SE['lin'] / se_lin)), 'ci_halfwidth_pct': float(np.median(np.expm1(1.96 * se_lin)) * 100)}
QUAL['M3 交互作用迴歸'] = {'analytic_vs_boot_ratio': float(np.median(SE['inter'] / se_int)), 'ci_halfwidth_pct': float(np.median(np.expm1(1.96 * se_int)) * 100)}
pickle.dump({'cov_lin': cov_lin, 'cov_int': cov_int, 'K': K, 'QUAL': QUAL, 'B': B, 'n_eval': len(EV),
             'median_ci_halfwidth_pct': {k: float(np.median(np.expm1(1.96 * v)) * 100) for k, v in SE.items()}}, open(os.path.join(MOD, 'ci.pkl'), 'wb'))
for k, v in QUAL.items(): print(k, {a: round(b, 3) for a, b in v.items()})
print(f'done {time.time() - T0:.0f}s')
