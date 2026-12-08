"""
05f_detail_gain.py — 資訊越細，預測越準嗎？

以相同的 LightGBM 設定（05 的最佳超參數）與相同的資料切分，一層一層加入更細的案件資訊，
比較測試集的刑度 MAE、刑種準確率與完全猜中天數。
  1 只有竊取金額 → 2 ＋16 項情狀 → 3 ＋經濟狀況、標的、金額來源 → 4 ＋審理法院 → 5 ＋12 項案件細節
  另有兩列「事後資訊」對照（實際預測時拿不到）：
  6 ＋承辦法官
  7 ＋判決文字（犯罪事實欄位前 600 字；其中混有刑度用語，屬資料洩漏，只作為反例）
輸出 output/detail_gain.json
"""
import os, json, pickle
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.metrics import mean_absolute_error, accuracy_score
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD

ROOT = os.path.join(os.path.dirname(__file__), '..'); OUT = os.path.join(ROOT, 'output')
A = pickle.load(open(os.path.join(ROOT, 'models', 'artifacts.pkl'), 'rb'))
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet')).reset_index(drop=True)
tr, va, te = A['tr'], A['va'], A['te']
BIN, SRC, ECON, ITEMS, COURTS, DETAIL = A['BIN'], A['SRC'], A['ECON'], A['ITEMS'], A['COURTS'], A['DETAIL']
z = ((df.log_amount - A['la_mu']) / A['la_sd']).to_numpy()
cidx = df.court.map({c: i for i, c in enumerate(COURTS)}).to_numpy().astype(float)
jc = df.judge_id.fillna('NA'); cnt = jc.iloc[tr].value_counts(); jc = jc.where(jc.map(cnt).fillna(0) >= 20, 'RARE')
jidx = jc.astype('category').cat.codes.to_numpy().astype(float)
txt = df.facts.fillna('').str.replace(r'[^一-鿿0-9]', '', regex=True)
vec = TfidfVectorizer(analyzer='char', ngram_range=(1, 2), min_df=5, max_features=60000, sublinear_tf=True).fit(txt.iloc[tr])
svd = TruncatedSVD(100, random_state=0).fit(vec.transform(txt.iloc[tr])); T = svd.transform(vec.transform(txt))

y = df.log_sent.to_numpy(); yc = df.pen_class.to_numpy(); t = np.round(df.sent_days.to_numpy())
vc = pd.Series(t[tr]).value_counts(); COMMON = np.sort(vc[vc >= 30].index.to_numpy())
lab = np.abs(np.log1p(t)[:, None] - np.log1p(COMMON)[None, :]).argmin(1)
HP = {k: A['LGB_HP'][k] for k in ['num_leaves', 'learning_rate', 'min_child_samples', 'feature_fraction', 'bagging_fraction', 'lambda_l2']}

def evaluate(X, cats):
    pr = {'verbose': -1, 'seed': 0, 'bagging_freq': 1, 'num_threads': 4, **HP}
    def fit(obj, yy, ex={}):
        return lgb.train({**pr, 'objective': obj, **ex}, lgb.Dataset(X[tr], yy[tr], categorical_feature=cats), 3000,
                         valid_sets=[lgb.Dataset(X[va], yy[va], categorical_feature=cats)], callbacks=[lgb.early_stopping(100, verbose=False)])
    r = fit('regression', y); c = fit('multiclass', yc, {'num_class': 3}); d = fit('multiclass', lab, {'num_class': len(COMMON)})
    return {'MAE_days': float(mean_absolute_error(np.expm1(y[te]), np.expm1(r.predict(X[te])))),
            'ACC': float(accuracy_score(yc[te], c.predict(X[te]).argmax(1))),
            'DAY_ACC': float((COMMON[d.predict(X[te]).argmax(1)] == t[te]).mean()), 'n_features': int(X.shape[1])}

stages = [('只有竊取金額', np.column_stack([z, z ** 2]), False),
          ('＋16 項情狀', np.column_stack([df[c].astype(float) for c in BIN]), False),
          ('＋經濟狀況、標的、金額來源', np.column_stack([(df.amount_src == s).astype(float) for s in SRC] + [(df.econ == e).astype(float) for e in ECON] + [(df.item_cat == i).astype(float) for i in ITEMS]), False),
          ('＋審理法院', cidx[:, None], True),
          ('＋12 項案件細節', np.column_stack([df[c].astype(float) for c in DETAIL]), False)]
X = np.zeros((len(df), 0)); cats = []; rows = []
for name, B, is_cat in stages:
    if is_cat: cats.append(X.shape[1])
    X = np.column_stack([X, B]); r = evaluate(X, cats or 'auto'); rows.append({'stage': name, 'kind': 'available', **r}); print(rows[-1], flush=True)
full, full_cats = X, list(cats)
r = evaluate(np.column_stack([full, jidx]), full_cats + [full.shape[1]]); rows.append({'stage': '＋承辦法官（判決後才知道）', 'kind': 'hindsight', **r}); print(rows[-1], flush=True)
r = evaluate(np.column_stack([full, T]), full_cats); rows.append({'stage': '＋判決文字（含刑度用語，資料洩漏）', 'kind': 'leak', **r}); print(rows[-1], flush=True)
json.dump({'rows': rows, 'detail_share': {c: float(df[c].mean()) for c in DETAIL}}, open(os.path.join(OUT, 'detail_gain.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
