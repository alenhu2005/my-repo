"""
05e_day_model.py — M6 天數分類模型：直接猜「會判幾天」

迴歸模型（M1–M5）預測的是平均刑度，例如 23.7 日；但法官幾乎只判 10、15、20、30 日這類整數，
所以把迴歸預測四捨五入後，完全猜中天數的比例只有約 3%。
本程式把「判幾天」當成分類問題：類別＝訓練集中出現 30 次以上的刑度（換算日數），
模型輸出每一種天數的機率，取機率最高者為預測。

  - LightGBM 多分類（隨機搜尋 14 組超參數，以驗證集準確率挑選）
  - PyTorch ANN 分類（5 組結構，以驗證集挑選，再用 5 個種子集成）
  - M6 = 兩者機率各占一半的平均（權重事先固定，不以測試集調整）

輸出：models/day_lgb.txt、models/day_ann_seed*.pt、output/day_model.json、
      figures/fig33_day_accuracy.png、docs/day.json（網頁用）
"""
import os, json, pickle
import numpy as np
import pandas as pd
import torch, torch.nn as nn
import lightgbm as lgb
from plotstyle import *

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'output'); MOD = os.path.join(ROOT, 'models'); DOCS = os.path.join(ROOT, 'docs')
A = pickle.load(open(os.path.join(MOD, 'artifacts.pkl'), 'rb'))
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
tr, va, te, P = A['tr'], A['va'], A['te'], A['P']
BIN, SRC, ECON, ITEMS, COURTS = A['BIN'], A['SRC'], A['ECON'], A['ITEMS'], A['COURTS']
DETAIL = A['DETAIL']

# ---- 與 05 相同的特徵（不含判決年度）----
la = df.log_amount.to_numpy(np.float64); z = (la - A['la_mu']) / A['la_sd']
X = np.column_stack([z, z ** 2] + [df[c].astype(float).to_numpy() for c in BIN] + [(df.amount_src == s).to_numpy(float) for s in SRC] +
                    [(df.econ == e).to_numpy(float) for e in ECON] + [(df.item_cat == i).to_numpy(float) for i in ITEMS] + [df[c].astype(float).to_numpy() for c in DETAIL]).astype(np.float32)
Xs = ((X - A['mu']) / A['sd']).astype(np.float32)
cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy()
X_tree = np.column_stack([X, np.eye(len(COURTS), dtype=np.float32)[cidx]]).astype(np.float32)

# ---- 標籤：實際換算日數（四捨五入）→ 最接近的常見刑度 ----
t = np.round(df.sent_days.to_numpy())
vc = pd.Series(t[tr]).value_counts(); COMMON = np.sort(vc[vc >= 30].index.to_numpy()); K = len(COMMON)
lab = np.abs(np.log1p(t)[:, None] - np.log1p(COMMON)[None, :]).argmin(1)
acc = lambda pr, idx: float((COMMON[pr.argmax(1)] == t[idx]).mean())
print(f'{K} 種常見刑度；測試集中 {np.isin(t[te], COMMON).mean():.1%} 落在其中')

# ---------------- LightGBM 多分類 ----------------
rng = np.random.default_rng(0); search = []; best = None
for i in range(14):
    hp = dict(num_leaves=int(rng.choice([7, 15, 31, 63])), learning_rate=float(rng.choice([0.02, 0.05])), min_child_samples=int(rng.choice([20, 50, 100, 200])),
              colsample_bytree=float(rng.choice([0.5, 0.8, 1.0])), reg_lambda=float(rng.choice([0, 1, 5])))
    m = lgb.LGBMClassifier(objective='multiclass', n_estimators=3000, subsample=0.8, subsample_freq=1, random_state=42, verbose=-1, **hp)
    m.fit(X_tree[tr], lab[tr], eval_X=(X_tree[va],), eval_y=(lab[va],), callbacks=[lgb.early_stopping(80, verbose=False)])
    v = acc(m.predict_proba(X_tree[va]), va); search.append({**hp, 'iters': int(m.best_iteration_), 'val_acc': v})
    print(f'LGB {i:2d} val {v:.4f} iters {m.best_iteration_} {hp}', flush=True)
    if best is None or v > best[0]: best = (v, hp, m)
LGB_HP, mL = best[1], best[2]
mL.booster_.save_model(os.path.join(MOD, 'day_lgb.txt'), num_iteration=mL.best_iteration_)
pL = mL.predict_proba(X_tree)

# ---------------- PyTorch ANN 分類 ----------------
class DayNet(nn.Module):
    def __init__(self, hidden, p, d_court=8):
        super().__init__()
        self.court_emb = nn.Embedding(len(COURTS), d_court); L = []; d = X.shape[1] + d_court
        for h in hidden: L += [nn.Linear(d, h), nn.BatchNorm1d(h), nn.ReLU(), nn.Dropout(p)]; d = h
        self.trunk = nn.Sequential(*L); self.head = nn.Linear(d, K)
    def forward(self, x, c): return self.head(self.trunk(torch.cat([x, self.court_emb(c)], 1)))
Xt, Ct, Yt = torch.tensor(Xs), torch.tensor(cidx), torch.tensor(lab)
def fit(cfg, seed):
    torch.manual_seed(seed); m = DayNet(cfg['hidden'], cfg['dropout'])
    opt = torch.optim.AdamW(m.parameters(), lr=cfg['lr'], weight_decay=cfg['wd']); lossf = nn.CrossEntropyLoss(label_smoothing=cfg['ls'])
    bv, bs, pat = -1, None, 0
    for ep in range(80):
        m.train()
        for b in torch.tensor(np.random.default_rng(seed + ep).permutation(tr)).split(256):
            opt.zero_grad(); lossf(m(Xt[b], Ct[b]), Yt[b]).backward(); opt.step()
        m.eval()
        with torch.no_grad(): v = acc(torch.softmax(m(Xt[va], Ct[va]), 1).numpy(), va)
        if v > bv: bv, bs, pat = v, {k: x.clone() for k, x in m.state_dict().items()}, 0
        else:
            pat += 1
            if pat >= 10: break
    m.load_state_dict(bs); m.eval(); return bv, m
def probs(m):
    with torch.no_grad(): return torch.softmax(m(Xt, Ct), 1).numpy()
CFGS = [dict(hidden=(128, 64), dropout=0.2, lr=1e-3, wd=1e-4, ls=0.0), dict(hidden=(256, 128), dropout=0.3, lr=1e-3, wd=1e-4, ls=0.0),
        dict(hidden=(256, 128), dropout=0.3, lr=1e-3, wd=1e-3, ls=0.05), dict(hidden=(512, 256), dropout=0.4, lr=5e-4, wd=1e-4, ls=0.0),
        dict(hidden=(256, 128, 64), dropout=0.3, lr=1e-3, wd=1e-4, ls=0.0)]
ann_search = []; bestA = None
for cfg in CFGS:
    v, m = fit(cfg, 42); ann_search.append({**cfg, 'hidden': list(cfg['hidden']), 'val_acc': v}); print('ANN', cfg, f'{v:.4f}', flush=True)
    if bestA is None or v > bestA[0]: bestA = (v, cfg, m)
ANN_CFG = bestA[1]; SEEDS = [42, 1, 2, 3, 4]; nets = [bestA[2]] + [fit(ANN_CFG, s)[1] for s in SEEDS[1:]]
for s, m in zip(SEEDS, nets): torch.save(m.state_dict(), os.path.join(MOD, f'day_ann_seed{s}.pt'))
pA = np.mean([probs(m) for m in nets], 0)
W_LGB = 0.5
pM = W_LGB * pL + (1 - W_LGB) * pA

# ---------------- 評估：各種誤差範圍的命中率 ----------------
def tol_table(pred, idx):
    r = np.round(pred).astype(float); tt = t[idx]; e = np.abs(r - tt)
    return {'exact': float((e == 0).mean()), 'pm1': float((e <= 1).mean()), 'pm3': float((e <= 3).mean()), 'pm5': float((e <= 5).mean()), 'pm10': float((e <= 10).mean()),
            'pct10': float((e <= 0.1 * tt).mean()), 'pct20': float((e <= 0.2 * tt).mean()), 'pct30': float((e <= 0.3 * tt).mean()), 'pct50': float((e <= 0.5 * tt).mean()),
            'x2': float(((r >= 0.5 * tt) & (r <= 2 * tt)).mean()), 'tol': float((e <= np.maximum(10, 0.5 * tt)).mean())}
TOL = {n: tol_table(np.expm1(P[n]['reg'][te]), te) for n in A['results']}
MODE = int(vc.index[0])   # 訓練集最常見的刑度
TOL['一律猜最常見刑度（%d 日）' % MODE] = tol_table(np.full(len(te), MODE), te)
D12 = {'LightGBM 分類': pL, 'ANN 分類（5 種子集成）': pA, 'M6 天數分類模型': pM}
for n, p in D12.items(): TOL[n] = tol_table(COMMON[p[te].argmax(1)], te)
top3 = lambda p, idx: float((COMMON[np.argsort(-p[idx], 1)[:, :3]] == t[idx][:, None]).any(1).mean())
# 預測機率的可靠度：最高機率 vs 實際命中率（分 5 組）
conf = pM[te].max(1); hit = COMMON[pM[te].argmax(1)] == t[te]; qs = np.quantile(conf, np.linspace(0, 1, 6))
calib = [{'lo': float(qs[i]), 'hi': float(qs[i + 1]), 'mean_conf': float(conf[(conf >= qs[i]) & (conf <= qs[i + 1])].mean()),
          'hit': float(hit[(conf >= qs[i]) & (conf <= qs[i + 1])].mean())} for i in range(5)]

# ---- 上限參考：若額外知道承辦法官 ----
jc = df.judge_id.fillna('NA'); cnt = jc.iloc[tr].value_counts(); jc = jc.where(jc.map(cnt).fillna(0) >= 20, 'RARE')
XJ = np.column_stack([X_tree, jc.astype('category').cat.codes.to_numpy()])
mJ = lgb.LGBMClassifier(objective='multiclass', n_estimators=3000, subsample=0.8, subsample_freq=1, random_state=42, verbose=-1, **LGB_HP)
mJ.fit(XJ[tr], lab[tr], eval_X=(XJ[va],), eval_y=(lab[va],), categorical_feature=[XJ.shape[1] - 1], callbacks=[lgb.early_stopping(80, verbose=False)])
judge_acc = acc(mJ.predict_proba(XJ[te]), te)

# ---- 上限參考：條件完全相同的案件，法官判的天數有多分散 ----
dg = df.assign(d=t, amt_bin=pd.cut(df.amount, [0, 500, 1000, 2000, 3000, 5000, 10000, 20000, 50000, 1e9]))
GK = ['court', 'amt_bin', 'econ', 'item_cat'] + BIN
big = dg[dg.groupby(GK, observed=True).d.transform('size') >= 20]; grp = big.groupby(GK, observed=True)
top_share = grp.d.agg(lambda s: s.value_counts(normalize=True).iloc[0]); gsize = grp.size()
k0 = gsize.idxmax(); g0 = grp.get_group(k0)
SAME = {'n_groups': int(len(gsize)), 'n_cases': int(gsize.sum()), 'top_share': float((top_share * gsize).sum() / gsize.sum()),
        'median_distinct': float(grp.d.nunique().median()),
        'example': {'court': g0.court_name.iloc[0], 'amt_bin': str(k0[1]), 'item': k0[3], 'flags': [b for b, v in zip(BIN, k0[4:]) if v], 'n': int(len(g0)),
                    'days': [[int(k), int(v)] for k, v in g0.d.value_counts().items()], 'pen': g0.pen_type.value_counts().to_dict()}}
print('same-case ceiling', SAME['top_share'], SAME['n_groups'], SAME['example'])

# 範例：測試集前幾筆
ex = []
for i in te[:8]:
    o = np.argsort(-pM[i])[:3]
    ex.append({'actual': int(t[i]), 'pen': df.pen_type.iloc[i], 'amount': float(df.amount.iloc[i]), 'court': df.court_name.iloc[i],
               'reg_pred': float(np.expm1(P['M5 綜合集成']['reg'][i])), 'top3': [[int(COMMON[k]), float(pM[i, k])] for k in o]})

R = {'common': COMMON.astype(int).tolist(), 'n_common': K, 'share_on_common_test': float(np.isin(t[te], COMMON).mean()), 'mode_days': MODE,
     'top_values_test': [[int(k), int(v)] for k, v in pd.Series(t[te]).value_counts().head(10).items()],
     'lgb_hp': LGB_HP, 'lgb_iters': int(mL.best_iteration_), 'lgb_search': search, 'ann_cfg': {**ANN_CFG, 'hidden': list(ANN_CFG['hidden'])}, 'ann_search': ann_search, 'w_lgb': W_LGB,
     'acc': {n: {'val': acc(p[va], va), 'test': acc(p[te], te), 'top3': top3(p, te)} for n, p in D12.items()},
     'judge_ceiling_acc': judge_acc, 'same_case': SAME, 'tolerance': TOL, 'calibration': calib, 'examples': ex, 'n_test': int(len(te))}
json.dump(R, open(os.path.join(OUT, 'day_model.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for n, v in R['acc'].items(): print(f'{n}: val {v["val"]:.4f} test {v["test"]:.4f} top3 {v["top3"]:.4f}')
print('judge ceiling', judge_acc)

# ---------------- 圖：各種誤差範圍的命中率 ----------------
fig, axes = plt.subplots(1, 2, figsize=(13, 4.8), gridspec_kw={'width_ratios': [1.5, 1]})
keys = [('exact', '完全相同'), ('pm5', '±5日'), ('pm10', '±10日'), ('pct50', '±50%'), ('tol', '±10日或±50%\n（本報告採用）')]
show = [('一律猜最常見刑度（%d 日）' % MODE, GRAY, '一律猜 %d 日' % MODE), ('M1 線性迴歸（含法院）', SERIES[0], 'M1 線性迴歸'),
        ('M4 ANN 集成（5 個模型）', SERIES[1], 'M4 ANN 集成'), ('M5 綜合集成', SERIES[3], 'M5 綜合集成'), ('M6 天數分類模型', SERIES[2], 'M6 天數分類')]
ax = axes[0]; w = 0.16; xx = np.arange(len(keys))
for j, (n, c, lbl) in enumerate(show):
    vals = [TOL[n][k] * 100 for k, _ in keys]
    ax.bar(xx + (j - 2) * w, vals, w, color=c, label=lbl)
    if n == 'M6 天數分類模型': ax.text(xx[0] + (j - 2) * w, vals[0] + 1, f'{vals[0]:.1f}%', ha='center', fontsize=9, color=TEXT)
    if n == 'M5 綜合集成': ax.text(xx[-1] + (j - 2) * w, vals[-1] + 1, f'{vals[-1]:.1f}%', ha='center', fontsize=9, color=TEXT)
ax.set_xticks(xx); ax.set_xticklabels([l for _, l in keys]); ax.set_ylabel('測試集命中率（%）'); ax.set_title('預測天數與實際天數的差距在範圍內的比例'); ax.set_ylim(0, 85)
ax.legend(ncol=3, fontsize=9, loc='upper left')
ax = axes[1]
nm = ['LightGBM 分類', 'ANN 分類（5 種子集成）', 'M6 天數分類模型']; lb = ['LightGBM\n分類', 'ANN 分類\n（5 種子）', 'M6\n兩者平均']
t1 = [R['acc'][n]['test'] * 100 for n in nm]; t3 = [R['acc'][n]['top3'] * 100 for n in nm]
xx = np.arange(3); ax.bar(xx - 0.18, t1, 0.36, color=SERIES[2], label='第一猜中'); ax.bar(xx + 0.18, t3, 0.36, color=BLUE_RAMP[2], label='前三猜中')
for i in range(3):
    ax.text(xx[i] - 0.18, t1[i] + 1, f'{t1[i]:.1f}%', ha='center', fontsize=9); ax.text(xx[i] + 0.18, t3[i] + 1, f'{t3[i]:.1f}%', ha='center', fontsize=9)
ax.set_xticks(xx); ax.set_xticklabels(lb); ax.set_ylim(0, max(t3) * 1.2); ax.set_title('天數分類模型：完全猜中天數'); ax.legend(fontsize=9, loc='upper left')
save(fig, 'fig33_day_accuracy.png')

# ---------------- 網頁匯出 docs/day.json ----------------
R6 = lambda x: np.round(np.asarray(x, dtype=np.float64), 6).tolist()
def lgb_flat(booster):
    trees = []
    for ti in booster.dump_model()['tree_info']:
        f, th, l, r, v = [], [], [], [], []
        def walk(n):
            i = len(f); f.append(-1); th.append(0); l.append(-1); r.append(-1); v.append(0)
            if 'split_feature' in n:
                f[i] = n['split_feature']; th[i] = round(float(n['threshold']), 6); l[i] = walk(n['left_child']); r[i] = walk(n['right_child'])
            else: v[i] = round(float(n['leaf_value']), 7)
            return i
        walk(ti['tree_structure']); trees.append({'f': f, 't': th, 'l': l, 'r': r, 'v': v})
    return trees
nets_js = []
for m in nets:
    s = m.state_dict(); layers, k = [], 0
    while f'trunk.{k}.weight' in s:
        layers.append({'W': R6(s[f'trunk.{k}.weight']), 'b': R6(s[f'trunk.{k}.bias']), 'bn_w': R6(s[f'trunk.{k + 1}.weight']), 'bn_b': R6(s[f'trunk.{k + 1}.bias']),
                       'bn_mean': R6(s[f'trunk.{k + 1}.running_mean']), 'bn_var': R6(s[f'trunk.{k + 1}.running_var'])}); k += 4
    nets_js.append({'emb': R6(s['court_emb.weight']), 'layers': layers, 'W': R6(s['head.weight']), 'b': R6(s['head.bias'])})
CHK = te[:40]
web = {'common': COMMON.astype(int).tolist(), 'w_lgb': W_LGB, 'lgb': lgb_flat(mL.booster_), 'anns': nets_js,
       'acc': {'test': R['acc']['M6 天數分類模型']['test'], 'top3': R['acc']['M6 天數分類模型']['top3'], 'n_test': int(len(te))},
       'check': [{'i': int(i), 'p': R6(pM[i])} for i in CHK]}
# Python 端自我驗證：手動走樹＝套件機率
def walk_raw(trees, x):
    raw = np.zeros(K)
    for j, tr_ in enumerate(trees):
        i = 0
        while tr_['f'][i] != -1: i = tr_['l'][i] if x[tr_['f'][i]] <= tr_['t'][i] else tr_['r'][i]
        raw[j % K] += tr_['v'][i]
    e = np.exp(raw - raw.max()); return e / e.sum()
assert max(np.abs(walk_raw(web['lgb'], X_tree[i]) - pL[i]).max() for i in CHK[:10]) < 1e-4
json.dump(web, open(os.path.join(DOCS, 'day.json'), 'w'), separators=(',', ':'))
print('day.json', f'{os.path.getsize(os.path.join(DOCS, "day.json")) / 1e6:.2f} MB')
