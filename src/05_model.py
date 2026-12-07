"""
05_model.py — 量刑預測模型：特徵工程、訓練、調參、測試集評估（不使用判決年度）

任務（多任務）：(1) 迴歸：log(1+刑度日數)　(2) 分類：刑種（罰金／拘役／有期徒刑）
特徵：log 金額、金額平方、16 項情狀（含無業）、金額來源、經濟狀況（4 級）、竊取標的（10 類）＋審理法院
　　　※ 不使用判決年度：預測對象是未來的案件，年度只會讓模型記住過去某一年的平均
模型：
  M0  平均數 baseline
  M1  線性迴歸（NumPy，不含法院）     M2  線性迴歸（NumPy，含法院）
  M3  交互作用迴歸（NumPy Ridge＋交互項）
  M4  k 近鄰（k-NN）                  M5  隨機森林
  M6  梯度提升樹（HistGradientBoosting）
  M7  LightGBM（隨機搜尋調參）
  M8  ANN（PyTorch，隨機搜尋調參）     M9  ANN 集成（5 個亂數種子平均）
  M10 ANN＋犯罪事實文字（僅報告）      M11 綜合集成（驗證集最佳 3 模型平均）
所有超參數一律以驗證集選擇，測試集只在最後評估一次。結果存入 models/，供 05b、05c 使用。
"""
import os, json, time, zlib, pickle, itertools, random
import numpy as np
import pandas as pd
import torch, torch.nn as nn, torch.nn.functional as F
from sklearn.metrics import mean_absolute_error, r2_score, accuracy_score, f1_score
from sklearn.ensemble import HistGradientBoostingRegressor, HistGradientBoostingClassifier, RandomForestRegressor, RandomForestClassifier
from sklearn.neighbors import KNeighborsRegressor, KNeighborsClassifier
from sklearn.linear_model import LogisticRegression
import lightgbm as lgb

torch.set_num_threads(4)
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output'); MOD = os.path.join(ROOT, 'models'); os.makedirs(MOD, exist_ok=True)
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
T0 = time.time()

# ================= 特徵工程（NumPy） =================
BIN = ['recidivist', 'recid_enhanced', 'prior_theft', 'clean_record', 'settled', 'returned', 'confess', 'joint',
       'foreigner', 'disability', 'elderly', 'supermarket', 'vehicle', 'cash', 'flag_simple', 'unemployed']
SRC = ['total', 'items', 'main_gain']
ECON = ['貧困', '勉持', '小康以上', '未載明']
ITEMS = ['其他', '汽機車', '自行車', '手機/3C', '現金/錢包', '金屬/電纜', '農漁產品', '酒類/食品', '衣物/包包/化妝品', '工具/零件']
FEAT_NAMES = ['log_amount', 'log_amount^2'] + BIN + ['src_' + s for s in SRC] + ['econ_' + e for e in ECON] + ['item_' + i for i in ITEMS]
la = df.log_amount.to_numpy(np.float64)
la_mu, la_sd = float(la.mean()), float(la.std())
z = (la - la_mu) / la_sd
X = np.column_stack([z, z ** 2] + [df[c].astype(float).to_numpy() for c in BIN] +
                    [(df.amount_src == s).to_numpy(float) for s in SRC] + [(df.econ == e).to_numpy(float) for e in ECON] + [(df.item_cat == i).to_numpy(float) for i in ITEMS]).astype(np.float32)
COURTS = sorted(df.court.unique()); cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy()
C1 = np.eye(len(COURTS), dtype=np.float32)[cidx]
y_reg = df.log_sent.to_numpy(np.float32); y_cls = df.pen_class.to_numpy(np.int64)
N_CORE = 2 + len(BIN) + len(SRC)          # 參與兩兩交互作用的特徵（金額、情狀、金額來源）

NB = 2 ** 17
def bigrams(s):
    s = ''.join(ch for ch in s if '一' <= ch <= '鿿')
    return [zlib.crc32(s[i:i + 2].encode()) % NB for i in range(len(s) - 1)] or [0]
tok = [bigrams(s) for s in df.facts.fillna('')]

rng = np.random.default_rng(42)
perm = rng.permutation(len(df))
n_tr, n_va = int(.7 * len(df)), int(.15 * len(df))
tr, va, te = perm[:n_tr], perm[n_tr:n_tr + n_va], perm[n_tr + n_va:]
mu, sd = X[tr].mean(0), X[tr].std(0) + 1e-6
Xs = ((X - mu) / sd).astype(np.float32)
X_tree = np.column_stack([X, C1]).astype(np.float32)           # 樹模型：原始特徵＋法院 one-hot

results, P = {}, {}   # P[name] = {'reg': 全部樣本的 log 預測, 'prob': 全部樣本的刑種機率}
def evaluate(name, reg_all, prob_all, extra=None):
    P[name] = {'reg': np.asarray(reg_all, np.float64), 'prob': np.asarray(prob_all, np.float64)}
    yt, pr, pc = y_reg[te], P[name]['reg'][te], P[name]['prob'][te].argmax(1)
    r = {'MAE_days': float(mean_absolute_error(np.expm1(yt), np.expm1(pr))), 'MedAE_days': float(np.median(np.abs(np.expm1(yt) - np.expm1(pr)))),
         'RMSE_log': float(np.sqrt(np.mean((yt - pr) ** 2))), 'R2_log': float(r2_score(yt, pr)),
         'ACC': float(accuracy_score(y_cls[te], pc)), 'F1_macro': float(f1_score(y_cls[te], pc, average='macro')),
         'val_MAE_days': float(mean_absolute_error(np.expm1(y_reg[va]), np.expm1(P[name]['reg'][va]))),
         'val_ACC': float(accuracy_score(y_cls[va], P[name]['prob'][va].argmax(1)))}
    if extra: r.update(extra)
    results[name] = r
    print(f'[{time.time() - T0:6.0f}s] {name:28s} MAE {r["MAE_days"]:.3f}  R2 {r["R2_log"]:.3f}  ACC {r["ACC"]:.4f}  F1 {r["F1_macro"]:.3f}  (val MAE {r["val_MAE_days"]:.3f})', flush=True)

# ---- M0 ----
evaluate('M0 平均數 baseline', np.full(len(df), y_reg[tr].mean()), np.tile(np.bincount(y_cls[tr], minlength=3) / len(tr), (len(df), 1)))

# ---- M1 / M2：NumPy 正規方程式 + 手刻 softmax 迴歸 ----
def np_ridge(A, y, lam=1e-3):
    A1 = np.column_stack([np.ones(len(A)), A]).astype(np.float64)
    return np.linalg.solve(A1.T @ A1 + lam * np.eye(A1.shape[1]), A1.T @ y)
def softmax_np(Z):
    Z = Z - Z.max(1, keepdims=True); E = np.exp(Z); return E / E.sum(1, keepdims=True)
def softmax_gd(A, y, epochs=400, lr=0.5, l2=1e-4):
    A1 = np.column_stack([np.ones(len(A)), A]).astype(np.float64); W = np.zeros((A1.shape[1], 3)); Y = np.eye(3)[y]
    for _ in range(epochs):
        W -= lr * (A1.T @ (softmax_np(A1 @ W) - Y) / len(A1) + l2 * W)
    return W
add1 = lambda A: np.column_stack([np.ones(len(A)), A])
LIN = {}
for name, A in [('M1 線性迴歸（不含法院）', Xs), ('M2 線性迴歸（含法院）', np.column_stack([Xs, C1[:, 1:]]))]:
    t = time.time(); beta = np_ridge(A[tr], y_reg[tr]); W = softmax_gd(A[tr], y_cls[tr])
    evaluate(name, add1(A) @ beta, softmax_np(add1(A) @ W), {'train_sec': round(time.time() - t, 2), 'params': int(beta.size + W.size)})
    LIN[name] = {'beta': beta, 'W': W}

# ---- M3：交互作用迴歸 ----
PAIRS = list(itertools.combinations(range(N_CORE), 2))
def make_inter(Xs_, C1_):
    zcol = Xs_[:, [0]]
    return np.column_stack([Xs_, C1_[:, 1:]] + [Xs_[:, [i]] * Xs_[:, [j]] for i, j in PAIRS] +
                           [zcol * Xs_[:, N_CORE:]] + [zcol * C1_[:, 1:]]).astype(np.float64)
XI = make_inter(Xs, C1)
best = None
for lam in [1, 10, 100, 1000]:
    b = np_ridge(XI[tr], y_reg[tr], lam); v = mean_absolute_error(np.expm1(y_reg[va]), np.expm1(add1(XI[va]) @ b))
    if best is None or v < best[0]: best = (v, lam, b)
INTER_LAM, beta_i = best[1], best[2]
bestc = None
for Cc in [0.05, 0.2, 1.0]:
    lr_ = LogisticRegression(C=Cc, max_iter=3000).fit(XI[tr], y_cls[tr]); v = accuracy_score(y_cls[va], lr_.predict(XI[va]))
    if bestc is None or v > bestc[0]: bestc = (v, Cc, lr_)
logit_i = bestc[2]
evaluate('M3 交互作用迴歸', add1(XI) @ beta_i, logit_i.predict_proba(XI), {'params': int(beta_i.size + logit_i.coef_.size), 'lambda': INTER_LAM, 'C': bestc[1], 'n_features': XI.shape[1]})

# ---- M4：k-NN（標準化特徵＋法院 one-hot）----
V = np.column_stack([Xs, C1]).astype(np.float32)
best = None
for k in [10, 20, 40, 80, 150]:
    m = KNeighborsRegressor(n_neighbors=k, n_jobs=4).fit(V[tr], y_reg[tr]); v = mean_absolute_error(np.expm1(y_reg[va]), np.expm1(m.predict(V[va])))
    if best is None or v < best[0]: best = (v, k)
KNN_K = best[1]
knn_r = KNeighborsRegressor(n_neighbors=KNN_K, n_jobs=4).fit(V[tr], y_reg[tr]); knn_c = KNeighborsClassifier(n_neighbors=KNN_K, n_jobs=4).fit(V[tr], y_cls[tr])
evaluate('M4 k 近鄰（k-NN）', knn_r.predict(V), knn_c.predict_proba(V), {'k': KNN_K})

# ---- M5：隨機森林（為能在網頁執行，限制樹的大小）----
best = None
for msl in [5, 15, 40]:
    m = RandomForestRegressor(n_estimators=60, max_leaf_nodes=512, min_samples_leaf=msl, max_features=0.5, n_jobs=4, random_state=0).fit(X_tree[tr], y_reg[tr])
    v = mean_absolute_error(np.expm1(y_reg[va]), np.expm1(m.predict(X_tree[va])))
    if best is None or v < best[0]: best = (v, msl, m)
RF_MSL, rf_r = best[1], best[2]
rf_c = RandomForestClassifier(n_estimators=60, max_leaf_nodes=512, min_samples_leaf=RF_MSL, max_features=0.5, n_jobs=4, random_state=0).fit(X_tree[tr], y_cls[tr])
evaluate('M5 隨機森林', rf_r.predict(X_tree), rf_c.predict_proba(X_tree), {'min_samples_leaf': RF_MSL, 'trees': 60})

# ---- M6：HistGradientBoosting ----
hgb_r = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.06, max_leaf_nodes=31, random_state=0, early_stopping=False).fit(X_tree[tr], y_reg[tr])
hgb_c = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.06, max_leaf_nodes=31, random_state=0, early_stopping=False).fit(X_tree[tr], y_cls[tr])
evaluate('M6 梯度提升樹（HistGB）', hgb_r.predict(X_tree), hgb_c.predict_proba(X_tree))

# ---- M7：LightGBM（隨機搜尋 16 組，驗證集 early stopping）----
random.seed(7)
SPACE = {'num_leaves': [15, 31, 63, 127], 'learning_rate': [0.02, 0.04, 0.08], 'min_child_samples': [10, 30, 80, 150],
         'feature_fraction': [0.6, 0.8, 1.0], 'bagging_fraction': [0.7, 0.9, 1.0], 'lambda_l2': [0, 1, 5, 20]}
lgb_rows = []
def lgb_fit(params, obj, ytr, yva, extra={}):
    pr = {'objective': obj, 'verbose': -1, 'seed': 0, 'bagging_freq': 1, 'num_threads': 4, **params, **extra}
    return lgb.train(pr, lgb.Dataset(X_tree[tr], ytr), num_boost_round=3000, valid_sets=[lgb.Dataset(X_tree[va], yva)],
                     callbacks=[lgb.early_stopping(100, verbose=False)])
for it in range(16):
    hp = {k: random.choice(v) for k, v in SPACE.items()}
    b = lgb_fit(hp, 'regression', y_reg[tr], y_reg[va])
    v = mean_absolute_error(np.expm1(y_reg[va]), np.expm1(b.predict(X_tree[va], num_iteration=b.best_iteration)))
    lgb_rows.append({**hp, 'rounds': b.best_iteration, 'val_MAE_days': v})
LGB_HP = sorted(lgb_rows, key=lambda r: r['val_MAE_days'])[0]
hpc = {k: LGB_HP[k] for k in SPACE}
lgb_r = lgb_fit(hpc, 'regression', y_reg[tr], y_reg[va])
lgb_c = lgb_fit(hpc, 'multiclass', y_cls[tr], y_cls[va], {'num_class': 3})
evaluate('M7 LightGBM（調參）', lgb_r.predict(X_tree, num_iteration=lgb_r.best_iteration), lgb_c.predict(X_tree, num_iteration=lgb_c.best_iteration),
         {'rounds_reg': lgb_r.best_iteration, 'rounds_cls': lgb_c.best_iteration})
pd.DataFrame(lgb_rows).sort_values('val_MAE_days').to_csv(os.path.join(OUT, 'lgb_hyperparam_search.csv'), index=False, encoding='utf-8-sig')

# ================= PyTorch ANN =================
class SentencingNet(nn.Module):
    """共享主幹＋兩個輸出頭：案件特徵 ⊕ 法院 Embedding（⊕ 文字 EmbeddingBag）→ [Linear→BN→ReLU→Dropout]×k → 刑度 / 刑種"""
    def __init__(self, n_feat, n_court, use_court=True, use_text=False, d_court=8, d_text=32, hidden=(128, 64), p=0.2):
        super().__init__()
        self.use_court, self.use_text = use_court, use_text
        d_in = n_feat
        if use_court: self.court_emb = nn.Embedding(n_court, d_court); d_in += d_court
        if use_text: self.text_emb = nn.EmbeddingBag(NB, d_text, mode='mean'); d_in += d_text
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

Xt, Ct, Yr, Yc = torch.tensor(Xs), torch.tensor(cidx), torch.tensor(y_reg), torch.tensor(y_cls)
def batch_text(idx):
    toks = [tok[i] for i in idx]
    return torch.tensor([b for t in toks for b in t]), torch.tensor([0] + list(np.cumsum([len(t) for t in toks])[:-1]))
def run(model, idx, train=False, opt=None, bs=256, lam=0.5):
    model.train(train)
    order = np.random.permutation(idx) if train else idx
    tot, out_r, out_c = 0.0, [], []
    for s in range(0, len(order), bs if train else 4096):
        b = order[s:s + (bs if train else 4096)]
        if train and len(b) < 2: continue
        tx, off = batch_text(b) if model.use_text else (None, None)
        with torch.set_grad_enabled(train):
            pr, pc = model(Xt[b], Ct[b], tx, off)
            loss = F.mse_loss(pr, Yr[b]) + lam * F.cross_entropy(pc, Yc[b])
            if train: opt.zero_grad(); loss.backward(); opt.step()
        tot += (F.mse_loss(pr, Yr[b]) + 0.5 * F.cross_entropy(pc, Yc[b])).item() * len(b)   # 驗證指標固定用 λ=0.5，可跨設定比較
        out_r.append(pr.detach()); out_c.append(pc.detach())
    return tot / len(order), torch.cat(out_r).numpy(), torch.cat(out_c).softmax(1).numpy()
def predict_all(model):
    model.eval(); outs_r, outs_p = [], []
    with torch.no_grad():
        for s in range(0, len(df), 4096):
            b = np.arange(s, min(s + 4096, len(df)))
            tx, off = batch_text(b) if model.use_text else (None, None)
            r, c = model(Xt[b], Ct[b], tx, off); outs_r.append(r.numpy()); outs_p.append(c.softmax(1).numpy())
    return np.concatenate(outs_r), np.concatenate(outs_p)
def fit(hp, seed=42, tr_idx=None, va_idx=None, use_text=False, use_court=True, max_epochs=100, patience=10, tag='tmp'):
    tr_idx = tr if tr_idx is None else tr_idx; va_idx = va if va_idx is None else va_idx
    torch.manual_seed(seed); np.random.seed(seed)
    model = SentencingNet(X.shape[1], len(COURTS), use_court=use_court, use_text=use_text, d_court=hp['d_court'], hidden=tuple(hp['hidden']), p=hp['dropout'])
    opt = torch.optim.AdamW(model.parameters(), lr=hp['lr'], weight_decay=hp['wd'])
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, factor=0.5, patience=3)
    best, wait, hist, t = 1e9, 0, [], time.time()
    path = os.path.join(MOD, f'{tag}.pt')
    for ep in range(max_epochs):
        ltr, _, _ = run(model, tr_idx, True, opt, bs=hp['batch'], lam=hp['lam'])
        lva, _, _ = run(model, va_idx)
        sched.step(lva); hist.append((ltr, lva))
        if lva < best - 1e-4: best, wait = lva, 0; torch.save(model.state_dict(), path)
        else:
            wait += 1
            if wait >= patience: break
    model.load_state_dict(torch.load(path)); model.eval()
    return model, {'val_loss': best, 'epochs': len(hist), 'train_sec': round(time.time() - t, 1), 'hist': hist,
                   'params': int(sum(p.numel() for p in model.parameters()))}

# ---- ANN 隨機搜尋（24 組）----
random.seed(2026)
ANN_SPACE = {'hidden': [(128, 64), (256, 128), (256, 128, 64), (512, 256), (512, 256, 128)], 'dropout': [0.1, 0.2, 0.3, 0.4],
             'lr': [1e-3, 2e-3, 3e-3], 'wd': [1e-5, 1e-4, 1e-3], 'd_court': [4, 8, 16], 'batch': [256, 512], 'lam': [0.5, 1.0]}
hp_rows = []
for it in range(24):
    hp = {k: random.choice(v) for k, v in ANN_SPACE.items()}
    m, info = fit(hp, max_epochs=60, patience=6)
    _, rv, pv = run(m, va)
    hp_rows.append({**{k: ('-'.join(map(str, v)) if k == 'hidden' else v) for k, v in hp.items()}, 'val_loss': info['val_loss'],
                    'val_MAE_days': float(mean_absolute_error(np.expm1(y_reg[va]), np.expm1(rv))), 'val_ACC': float(accuracy_score(y_cls[va], pv.argmax(1))),
                    'epochs': info['epochs'], 'sec': info['train_sec']})
    print(f'  ANN HP {it + 1:2d}/24 {hp_rows[-1]}', flush=True)
HP = pd.DataFrame(hp_rows).sort_values('val_loss')
HP.to_csv(os.path.join(OUT, 'ann_hyperparam_search.csv'), index=False, encoding='utf-8-sig')
b0 = HP.iloc[0]
BEST_HP = {'hidden': [int(v) for v in str(b0.hidden).split('-')], 'dropout': float(b0.dropout), 'lr': float(b0.lr), 'wd': float(b0.wd),
           'd_court': int(b0.d_court), 'batch': int(b0.batch), 'lam': float(b0.lam)}
print('BEST ANN HP', BEST_HP, flush=True)

# M8：單一 ANN（seed 42）；M9：5 個種子集成
ann_models, ann_infos = [], []
for sd_ in [42, 1, 2, 3, 4]:
    m, info = fit(BEST_HP, seed=sd_, tag=f'ann_seed{sd_}'); ann_models.append(m); ann_infos.append(info)
r8, p8 = predict_all(ann_models[0])
evaluate('M8 ANN（調參）', r8, p8, {'params': ann_infos[0]['params'], 'epochs': ann_infos[0]['epochs'], 'train_sec': ann_infos[0]['train_sec']})
allr, allp = zip(*[predict_all(m) for m in ann_models])
evaluate('M9 ANN 集成（5 個模型）', np.mean(allr, 0), np.mean(allp, 0), {'params': int(sum(i['params'] for i in ann_infos)), 'train_sec': round(sum(i['train_sec'] for i in ann_infos), 1)})
# M10：加入犯罪事實文字
m10, info10 = fit(BEST_HP, seed=42, use_text=True, tag='ann_text')
r10, p10 = predict_all(m10)
evaluate('M10 ANN＋文字', r10, p10, {'params': info10['params'], 'epochs': info10['epochs'], 'train_sec': info10['train_sec']})
# 附：ANN 不含法院（看法院資訊的貢獻）
m_nc, info_nc = fit(BEST_HP, seed=42, use_court=False, tag='ann_nocourt')
r_nc, p_nc = predict_all(m_nc)
ANN_NOCOURT = {'MAE_days': float(mean_absolute_error(np.expm1(y_reg[te]), np.expm1(r_nc[te]))), 'ACC': float(accuracy_score(y_cls[te], p_nc[te].argmax(1)))}

# M11：綜合集成（M3–M9 中驗證集 MAE 最佳的 3 個）
cand = [n for n in results if n[:3].strip() in ('M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9')]
ENS = sorted(cand, key=lambda n: results[n]['val_MAE_days'])[:3]
ENS = [n for n in ENS if n != 'M8 ANN（調參）'] if 'M9 ANN 集成（5 個模型）' in ENS else ENS   # 不重複放入同一族的 ANN
if len(ENS) < 3:
    ENS += [n for n in sorted(cand, key=lambda n: results[n]['val_MAE_days']) if n not in ENS and n != 'M8 ANN（調參）'][:3 - len(ENS)]
evaluate('M11 綜合集成', np.mean([P[n]['reg'] for n in ENS], 0), np.mean([P[n]['prob'] for n in ENS], 0), {'members': ENS})
print('ENSEMBLE members', ENS, flush=True)

# 時間外推：2019–2025 訓練、2026 測試（ANN 最佳設定）
rest = np.where(df.year < 2026)[0]; te_t = np.where(df.year == 2026)[0]
rest = np.random.default_rng(1).permutation(rest); trt, vat = rest[:int(.85 * len(rest))], rest[int(.85 * len(rest)):]
mt, _ = fit(BEST_HP, seed=42, tr_idx=trt, va_idx=vat, tag='ann_timesplit')
rt, pt = predict_all(mt)
TIME_RESULT = {'MAE_days': float(mean_absolute_error(np.expm1(y_reg[te_t]), np.expm1(rt[te_t]))), 'R2_log': float(r2_score(y_reg[te_t], rt[te_t])),
               'ACC': float(accuracy_score(y_cls[te_t], pt[te_t].argmax(1))), 'F1_macro': float(f1_score(y_cls[te_t], pt[te_t].argmax(1), average='macro')),
               'n_train': int(len(trt)), 'n_test': int(len(te_t))}

# ---- 存檔 ----
pd.DataFrame(results).T.to_csv(os.path.join(OUT, 'model_results.csv'), encoding='utf-8-sig')
art = {'FEAT_NAMES': FEAT_NAMES, 'BIN': BIN, 'SRC': SRC, 'ECON': ECON, 'ITEMS': ITEMS, 'COURTS': COURTS, 'N_CORE': N_CORE, 'PAIRS': PAIRS,
       'la_mu': la_mu, 'la_sd': la_sd, 'mu': mu, 'sd': sd, 'tr': tr, 'va': va, 'te': te, 'results': results, 'P': P,
       'LIN': LIN, 'beta_i': beta_i, 'INTER_LAM': INTER_LAM, 'logit_i_coef': logit_i.coef_, 'logit_i_intercept': logit_i.intercept_,
       'KNN_K': KNN_K, 'BEST_HP': BEST_HP, 'ENS': ENS, 'TIME_RESULT': TIME_RESULT, 'ANN_NOCOURT': ANN_NOCOURT, 'LGB_HP': LGB_HP,
       'hist': {'M8': ann_infos[0]['hist'], 'M10': info10['hist'], 'nocourt': info_nc['hist']}, 'n_hp': len(HP), 'hp_top': HP.head(8).to_dict('records')}
pickle.dump(art, open(os.path.join(MOD, 'artifacts.pkl'), 'wb'))
pickle.dump({'rf_r': rf_r, 'rf_c': rf_c, 'hgb_r': hgb_r, 'hgb_c': hgb_c, 'knn_r': knn_r, 'knn_c': knn_c, 'logit_i': logit_i}, open(os.path.join(MOD, 'sk_models.pkl'), 'wb'))
lgb_r.save_model(os.path.join(MOD, 'lgb_reg.txt'), num_iteration=lgb_r.best_iteration)
lgb_c.save_model(os.path.join(MOD, 'lgb_cls.txt'), num_iteration=lgb_c.best_iteration)
print(f'done in {time.time() - T0:.0f}s', flush=True)
