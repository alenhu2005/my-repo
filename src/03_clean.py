"""
03_clean.py — 依序套用篩選條件，產生分析用資料集，並記錄每一步剩下多少筆（清洗漏斗）
"""
import os, json
import numpy as np
import pandas as pd

ROOT = os.path.join(os.path.dirname(__file__), '..')
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'parsed.parquet'))
AMEND = pd.Timestamp('2019-05-31')  # 刑法第320條修正(108.05.29公布)生效日

steps = []
def step(name, mask, note=''):
    global df
    before = len(df)
    df = df[mask].copy()
    steps.append({'step': name, 'before': before, 'removed': before - len(df), 'after': len(df), 'note': note})

steps.append({'step': '原始下載判決', 'before': len(df), 'removed': 0, 'after': len(df), 'note': '案由竊盜、主文含「犯竊盜罪」之地方法院刑事判決（主文未建索引之月份改以案由查詢）'})
step('去除重複', ~df.jid.duplicated(), '同一裁判字號只留一筆')
step('僅第一審', df.flag_first_instance, '排除簡上、上訴、抗告、聲請等案件字別')
step('主文可辨識', df.has_main & (df.n_theft >= 1), '找不到主文段落，或主文無「犯竊盜罪」（多為以案由查詢下載的其他罪名判決）')
step('排除加重竊盜', ~df.flag_aggravated, '刑法第321條加重竊盜')
step('排除無罪/免訴/不受理', ~df.flag_acquit, '主文含部分無罪等')
step('排除竊盜未遂', ~df.flag_attempt, '未遂犯得減輕其刑，量刑基準不同')
step('單一被告單一罪', df.flag_single, '排除數罪併罰（又犯、應執行、主文有兩個以上刑度）與多名被告')
step('適用新法：判決日', df.date >= AMEND, '判決日早於108/05/31者')
step('適用新法：未依舊法', ~df.flag_old_law, '新舊法比較後適用修正前第320條者')
step('刑度可解析', df.pen_type.isin(['有期徒刑', '拘役', '罰金']), '免刑或格式異常')
step('排除併科罰金', ~df.flag_joint_fine, '有期徒刑併科罰金（§320 I 無併科規定，屬特殊案例）')
step('金額可抽取', df.amount.notna() & (df.amount > 0), '判決未記載竊得財物價值')

# 統一刑度：以「日」為單位
rate = df.conv_rate.where(df.conv_rate.between(1000, 3000), 1000)
df['sent_days'] = np.select(
    [df.pen_type == '有期徒刑', df.pen_type == '拘役', df.pen_type == '罰金'],
    [df.prison_m * 30, df.detention_d, df.fine / rate], np.nan)

valid = df.sent_days.between(1, 365 * 7.5) & df.amount.between(1, 1e7)
step('刑度/金額合理範圍', valid, '刑度1日～7.5年、金額1元～1千萬元（排除抽取錯誤）')
# 極端值：金額前 0.5% 視為極端值移除（多為贓物總額誤抓或特殊案件）
hi = df.amount.quantile(0.995)
step('移除金額極端值', df.amount <= hi, f'金額 > {hi:,.0f} 元（前 0.5%）')

df['log_amount'] = np.log10(df.amount)
df['log_sent'] = np.log1p(df.sent_days)
df['year'] = df.date.dt.year
df['ym'] = df.date.dt.to_period('M').astype(str)
df['pen_class'] = df.pen_type.map({'罰金': 0, '拘役': 1, '有期徒刑': 2})

out = os.path.join(ROOT, 'data', 'processed')
df.drop(columns=['main']).to_parquet(os.path.join(out, 'clean.parquet'))
pd.DataFrame(steps).to_csv(os.path.join(out, 'funnel.csv'), index=False, encoding='utf-8-sig')
print(pd.DataFrame(steps).to_string())
print(df.pen_type.value_counts(), df.court.value_counts().tail())
