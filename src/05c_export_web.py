"""
05c_export_web.py — 匯出網頁版（GitHub Pages）所需的所有模型
docs/model.json : 特徵定義、線性迴歸、交互作用迴歸、ANN（5 個種子）、集成設定、各模型測試集表現
docs/knn.json   : k-NN 的訓練樣本（精簡編碼）
docs/rf.json    : 隨機森林（迴歸＋分類）
docs/hgb.json   : HistGradientBoosting（迴歸＋分類）
docs/lgb.json   : LightGBM（迴歸＋分類）
並以 Python 預測值作為 check 欄位，供 JavaScript 實作逐一比對。
"""
import os, json, pickle
import numpy as np
import pandas as pd
import torch
import lightgbm as lgb

ROOT = os.path.join(os.path.dirname(__file__), '..'); MOD = os.path.join(ROOT, 'models'); DOCS = os.path.join(ROOT, 'docs')
os.makedirs(DOCS, exist_ok=True)
A = pickle.load(open(os.path.join(MOD, 'artifacts.pkl'), 'rb')); SK = pickle.load(open(os.path.join(MOD, 'sk_models.pkl'), 'rb'))
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
BIN, SRC, ECON, ITEMS, COURTS = A['BIN'], A['SRC'], A['ECON'], A['ITEMS'], A['COURTS']
tr, te, P, results = A['tr'], A['te'], A['P'], A['results']
MS = json.load(open(os.path.join(ROOT, 'output', 'model_stats.json'), encoding='utf-8'))
R6 = lambda x: np.round(np.asarray(x, dtype=np.float64), 6).tolist()
R4 = lambda x: np.round(np.asarray(x, dtype=np.float64), 4).tolist()

la = df.log_amount.to_numpy(np.float64); z = (la - A['la_mu']) / A['la_sd']
X = np.column_stack([z, z ** 2] + [df[c].astype(float).to_numpy() for c in BIN] + [(df.amount_src == s).to_numpy(float) for s in SRC] +
                    [(df.econ == e).to_numpy(float) for e in ECON] + [(df.item_cat == i).to_numpy(float) for i in ITEMS]).astype(np.float32)
cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy()
C1 = np.eye(len(COURTS), dtype=np.float32)[cidx]; X_tree = np.column_stack([X, C1]).astype(np.float32)
names_map = df.drop_duplicates('court').set_index('court')[['court_name', 'region']]
CHK = te[:40]   # 用來比對 JS 與 Python 的測試案件

# ---------------- 核心 model.json ----------------
anns = []
for sd_ in [42, 1, 2, 3, 4]:
    s = torch.load(os.path.join(MOD, f'ann_seed{sd_}.pt'))
    layers, k = [], 0
    while f'trunk.{k}.weight' in s:
        layers.append({'W': R6(s[f'trunk.{k}.weight']), 'b': R6(s[f'trunk.{k}.bias']), 'bn_w': R6(s[f'trunk.{k + 1}.weight']), 'bn_b': R6(s[f'trunk.{k + 1}.bias']),
                       'bn_mean': R6(s[f'trunk.{k + 1}.running_mean']), 'bn_var': R6(s[f'trunk.{k + 1}.running_var'])}); k += 4
    anns.append({'emb': R6(s['court_emb.weight']), 'layers': layers, 'reg_W': R6(s['head_reg.weight']), 'reg_b': R6(s['head_reg.bias']),
                 'cls_W': R6(s['head_cls.weight']), 'cls_b': R6(s['head_cls.bias'])})
WEB_MODELS = ['M2 線性迴歸（含法院）', 'M3 交互作用迴歸', 'M4 k 近鄰（k-NN）', 'M5 隨機森林', 'M6 梯度提升樹（HistGB）', 'M7 LightGBM（調參）',
              'M8 ANN（調參）', 'M9 ANN 集成（5 個模型）', 'M11 綜合集成']
y_reg = df.log_sent.to_numpy();
# 平均刑度的 95% 信賴區間：線性與交互作用迴歸用解析共變異矩陣；其他模型用 bootstrap 估計的倍數（見 05d_ci.py）
CI = pickle.load(open(os.path.join(MOD, 'ci.pkl'), 'rb'))
SIG = lambda M_: [[float(f'{v:.7g}') for v in row] for row in np.asarray(M_)]
def stable_cov(cov, rows):
    # one-hot 群組（金額來源、經濟狀況、竊取標的）與截距共線，Ridge 使這些方向的變異數極大；
    # 合法輸入在這些方向上的分量為 0，故以特徵分解移除，避免匯出時的捨入誤差破壞抵消
    w, V = np.linalg.eigh(cov); keep = w < np.median(w) * 1e4
    cs = (V[:, keep] * w[keep]) @ V[:, keep].T
    full = np.sqrt(np.einsum('ij,jk,ik->i', rows, cov, rows)); red = np.sqrt(np.einsum('ij,jk,ik->i', rows, cs, rows))
    assert np.max(np.abs(full - red) / full) < 1e-3, ('stable_cov', np.max(np.abs(full - red) / full))
    return cs, int((~keep).sum())
xs_chk = (X[CHK] - A['mu']) / A['sd']; oh_chk = np.eye(len(COURTS))[cidx[CHK]][:, 1:]
rows_lin = np.column_stack([np.ones(len(CHK)), xs_chk, oh_chk])
rows_int = np.column_stack([np.ones(len(CHK)), xs_chk, oh_chk] + [xs_chk[:, [i]] * xs_chk[:, [j]] for i, j in A['PAIRS']] + [xs_chk[:, [0]] * xs_chk[:, A['N_CORE']:]] + [xs_chk[:, [0]] * oh_chk])
cl, dl = stable_cov(CI['cov_lin'], rows_lin); ci_, di_ = stable_cov(CI['cov_int'], rows_int)
print('移除共線方向：線性', dl, '個，交互作用', di_, '個')
ci_export = {'cov_lin': SIG(cl), 'cov_int': SIG(ci_), 'k': CI['K'], 'B': CI['B']}
core = {'feat_names': list(A['FEAT_NAMES']), 'bin': BIN, 'src': SRC, 'econ': ECON, 'items': ITEMS, 'n_core': A['N_CORE'], 'pairs': [list(p) for p in A['PAIRS']],
        'la_mu': A['la_mu'], 'la_sd': A['la_sd'], 'mu': R6(A['mu']), 'sd': R6(A['sd']), 'courts': COURTS,
        'court_names': [names_map.loc[c, 'court_name'] for c in COURTS], 'court_regions': [names_map.loc[c, 'region'] for c in COURTS],
        'court_n': [int((df.court == c).sum()) for c in COURTS], 'item_n': {i: int((df.item_cat == i).sum()) for i in ITEMS},
        'linear': {'beta': R6(A['LIN']['M2 線性迴歸（含法院）']['beta']), 'W': R6(A['LIN']['M2 線性迴歸（含法院）']['W'])},
        'inter': {'beta': R6(A['beta_i']), 'coef': R6(A['logit_i_coef']), 'intercept': R6(A['logit_i_intercept'])},
        'anns': anns, 'ensemble': A['ENS'], 'models': WEB_MODELS, 'ci': ci_export,
        'metrics': {n: {k: MS['results'][n][k] for k in ['MAE_days', 'R2_log', 'ACC', 'F1_macro', 'DAY_ACC', 'DAY_ACC_SNAP']} for n in list(results)},
        'common_days': MS['day_info']['common_values'],
        'n_train': int(len(tr)), 'n_test': int(len(te)), 'n_total': int(len(df)),
        'check': [{'x': R6(X[i]), 'court': int(cidx[i]), **{n: {'reg': float(P[n]['reg'][i]), 'prob': R6(P[n]['prob'][i])} for n in WEB_MODELS}} for i in CHK]}
json.dump(core, open(os.path.join(DOCS, 'model.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

# ---------------- k-NN：訓練樣本精簡編碼 ----------------
flags_bits = sum((df[c].astype(int).to_numpy() << j) for j, c in enumerate(BIN))
rows = np.column_stack([np.round(z, 4), flags_bits, df.amount_src.map({s: i for i, s in enumerate(SRC)}), df.econ.map({e: i for i, e in enumerate(ECON)}),
                        df.item_cat.map({s: i for i, s in enumerate(ITEMS)}), cidx, np.round(y_reg, 4), df.pen_class])[tr]
json.dump({'k': int(A['KNN_K']), 'cols': ['z', 'flags', 'src', 'econ', 'item', 'court', 'y_reg', 'y_cls'], 'rows': [[float(r[0]), int(r[1]), int(r[2]), int(r[3]), int(r[4]), int(r[5]), float(r[6]), int(r[7])] for r in rows]},
          open(os.path.join(DOCS, 'knn.json'), 'w'), separators=(',', ':'))

# ---------------- 隨機森林 ----------------
def sk_tree(t, cls=False):
    leaf = t.children_left == -1
    if cls:
        v = t.value[:, 0, :]; v = v / v.sum(1, keepdims=True); val = [R4(v[i]) if leaf[i] else 0 for i in range(t.node_count)]
    else:
        val = [round(float(t.value[i, 0, 0]), 5) if leaf[i] else 0 for i in range(t.node_count)]
    feat = np.where(leaf, -1, t.feature)   # sklearn 葉節點的 feature 為 -2，統一改成 -1
    return {'f': feat.tolist(), 't': np.round(t.threshold, 6).tolist(), 'l': t.children_left.tolist(), 'r': t.children_right.tolist(), 'v': val}
json.dump({'reg': [sk_tree(e.tree_) for e in SK['rf_r'].estimators_], 'cls': [sk_tree(e.tree_, True) for e in SK['rf_c'].estimators_]},
          open(os.path.join(DOCS, 'rf.json'), 'w'), separators=(',', ':'))

# ---------------- HistGradientBoosting ----------------
def hgb_trees(model):
    out = []
    for it in model._predictors:
        out.append([{'f': p.nodes['feature_idx'].tolist(), 't': np.round(p.nodes['num_threshold'], 6).tolist(), 'l': p.nodes['left'].tolist(),
                     'r': p.nodes['right'].tolist(), 'leaf': p.nodes['is_leaf'].astype(int).tolist(), 'v': np.round(p.nodes['value'], 6).tolist()} for p in it])
    return out
json.dump({'reg': {'base': float(np.ravel(SK['hgb_r']._baseline_prediction)[0]), 'iters': hgb_trees(SK['hgb_r'])},
           'cls': {'base': R6(np.ravel(SK['hgb_c']._baseline_prediction)), 'iters': hgb_trees(SK['hgb_c'])}},
          open(os.path.join(DOCS, 'hgb.json'), 'w'), separators=(',', ':'))

# ---------------- LightGBM ----------------
def lgb_flat(booster):
    trees = []
    for ti in booster.dump_model()['tree_info']:
        f, t, l, r, v = [], [], [], [], []
        def walk(n):
            i = len(f); f.append(-1); t.append(0); l.append(-1); r.append(-1); v.append(0)
            if 'split_feature' in n:
                f[i] = n['split_feature']; t[i] = round(float(n['threshold']), 6)
                l[i] = walk(n['left_child']); r[i] = walk(n['right_child'])
            else:
                v[i] = round(float(n['leaf_value']), 7)
            return i
        walk(ti['tree_structure']); trees.append({'f': f, 't': t, 'l': l, 'r': r, 'v': v})
    return trees
lr_ = lgb.Booster(model_file=os.path.join(MOD, 'lgb_reg.txt')); lc_ = lgb.Booster(model_file=os.path.join(MOD, 'lgb_cls.txt'))
json.dump({'reg': lgb_flat(lr_), 'cls': lgb_flat(lc_), 'num_class': 3}, open(os.path.join(DOCS, 'lgb.json'), 'w'), separators=(',', ':'))
# Python 端自我驗證：手動走樹＝套件預測
def walk_pred(trees, x):
    s = 0.0
    for tr_ in trees:
        i = 0
        while tr_['f'][i] != -1: i = tr_['l'][i] if x[tr_['f'][i]] <= tr_['t'][i] else tr_['r'][i]
        s += tr_['v'][i]
    return s
lr_trees = lgb_flat(lr_)
assert max(abs(walk_pred(lr_trees, X_tree[i]) - P['M7 LightGBM（調參）']['reg'][i]) for i in CHK[:10]) < 1e-3
rf_trees = [sk_tree(e.tree_) for e in SK['rf_r'].estimators_]
assert max(abs(walk_pred(rf_trees, X_tree[i]) / len(rf_trees) - P['M5 隨機森林']['reg'][i]) for i in CHK[:10]) < 1e-3
for f in ['model.json', 'knn.json', 'rf.json', 'hgb.json', 'lgb.json']:
    print(f, f'{os.path.getsize(os.path.join(DOCS, f)) / 1e6:.2f} MB')
