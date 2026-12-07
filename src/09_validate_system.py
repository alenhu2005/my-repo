"""09_validate_system.py — 與司法院事實型量刑資訊系統查詢結果交叉驗證（臺北地院、109–115 年、§320 I、坦承）"""
import os, json
import numpy as np, pandas as pd
ROOT = os.path.join(os.path.dirname(__file__), '..'); OUT = os.path.join(ROOT, 'output')
sysq = json.load(open(os.path.join(OUT, 'system_query_taipei.json'), encoding='utf-8'))
parsed = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'parsed.parquet'))
clean = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet'))

def summarize(d):
    out = {'n': int(len(d))}
    for k in ['有期徒刑', '拘役', '罰金']:
        s = d[d.pen_type == k]
        r = {'n': int(len(s)), 'share': float(len(s) / max(len(d), 1))}
        if k == '有期徒刑': r.update(mean=float(s.prison_m.mean()), min=float(s.prison_m.min()), max=float(s.prison_m.max()))
        if k == '拘役': r.update(mean=float(s.detention_d.mean()), min=float(s.detention_d.min()), max=float(s.detention_d.max()))
        if k == '罰金': r.update(mean=float(s.fine.mean()), min=float(s.fine.min()), max=float(s.fine.max()))
        out[k] = r
    return out

# A：與系統條件最接近 — 臺北、2020–2026 判決、單一罪、新舊法皆含、坦承（不要求金額）
base = parsed[(parsed.court == 'TPD') & (parsed.date >= '2020-01-01') & parsed.flag_first_instance & parsed.flag_single & ~parsed.flag_attempt &
              ~parsed.flag_acquit & ~parsed.flag_aggravated & parsed.pen_type.isin(['有期徒刑', '拘役', '罰金'])]
A = summarize(base[base.confess])
# B：本研究分析樣本 — 臺北、2020–2026、坦承
cl = clean[(clean.court == 'TPD') & (clean.date >= '2020-01-01')]
B = summarize(cl[cl.confess.astype(bool)])
res = {'system': sysq, 'ours_all': A, 'ours_clean': B}
json.dump(res, open(os.path.join(OUT, 'system_validation.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({'A': A, 'B': B}, ensure_ascii=False, indent=1))
