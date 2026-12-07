"""10_update_readme.py — 依最新分析結果，重寫 README.md 的「主要結果」區塊"""
import os, json
ROOT = os.path.join(os.path.dirname(__file__), '..'); OUT = os.path.join(ROOT, 'output')
M = json.load(open(os.path.join(OUT, 'model_stats.json'))); S = json.load(open(os.path.join(OUT, 'stats.json'))); E = json.load(open(os.path.join(OUT, 'stats_extra.json'))); DY = json.load(open(os.path.join(OUT, 'day_model.json')))
R = M['results']
rows = '\n'.join(f"| {k} | {v['MAE_days']:.2f} | {v['ACC'] * 100:.1f}% | {v['DAY_ACC'] * 100:.1f}% | {v['DAY_TOL'] * 100:.1f}% |" for k, v in R.items())
m12 = DY['acc']['M6 天數分類模型']; t12 = DY['tolerance']['M6 天數分類模型']
rows += f"\n| M6 天數分類模型 | – | – | {m12['test'] * 100:.1f}% | {t12['tol'] * 100:.1f}% |"
new = f"""## 主要結果

| 項目 | 結果 |
|---|---|
| 資料 | 原始判決 {S['n_raw']:,} 筆 → 分析樣本 {S['n_clean']:,} 筆 |
| 金額與刑度 | 控制其他因素後，金額加倍，刑度約增加 {S['amount_double_effect_pct']:.0f}% |
| 法院差異 | 控制案件特徵後，法院效果顯著（F = {S['anova_court_F']:.1f}，p < 0.001） |
| 法官差異 | 殘差 R²：只用法院 {E['judge']['r2_court']:.3f} → 改用法官 {E['judge']['r2_judge']:.3f} |
| 經濟狀況 | 控制前科、累犯等因素後，貧困／勉持比小康以上僅高 {E['econ']['effects']['貧困']['pct']:.1f}%／{E['econ']['effects']['勉持']['pct']:.1f}% |
| 緩刑 | 無前科且已和解者 {E['probation']['rate_by_profile']['無前科＋已和解'] * 100:.0f}% 獲緩刑；控制其他因素後，有期徒刑獲緩刑的勝算為拘役的 {E['probation']['or_pen_vs_detention']['有期徒刑']:.2f} 倍 |
| 猜中確切天數 | M6 天數分類模型完全猜中 {m12['test'] * 100:.1f}%（前三猜中 {m12['top3'] * 100:.1f}%）；條件完全相同的案件，猜最常見天數的上限約 {DY['same_case']['top_share'] * 100:.0f}% |
| 準確率上限 | 額外知道承辦法官，LightGBM 刑種準確率由 {M['judge_ceiling']['base_ACC'] * 100:.1f}% 升至 {M['judge_ceiling']['ACC'] * 100:.1f}% |

### 測試集模型比較（不使用判決年度）

| 模型 | MAE（日） | 刑種準確率 | 日數：完全相同 | 日數：±10日或±50% |
|---|---|---|---|---|
{rows}

日數準確率以換算日數計（罰金 5,000 元＝拘役 5 日＝5 日），預測天數四捨五入後比對；±10日或±50% 取兩者較寬者。

"""
p = os.path.join(ROOT, 'README.md'); r = open(p, encoding='utf-8').read()
a, b = r.index('## 主要結果'), r.index('## 檔案結構')
open(p, 'w', encoding='utf-8').write(r[:a] + new + r[b:])
print('README updated')
