"""06_diagrams.py — 流程圖與 ANN 架構圖（matplotlib 繪製）"""
from plotstyle import *
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

def box(ax, x, y, w, h, text, fc, ec=None, fs=10.5, color=TEXT, bold=False):
    ax.add_patch(FancyBboxPatch((x - w / 2, y - h / 2), w, h, boxstyle='round,pad=0.02,rounding_size=0.12', fc=fc, ec=ec or fc, lw=1.5))
    ax.text(x, y, text, ha='center', va='center', fontsize=fs, color=color, fontweight='bold' if bold else 'normal', linespacing=1.4)

def arrow(ax, x1, y1, x2, y2, color='#888888'):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle='-|>', mutation_scale=14, color=color, lw=1.5, shrinkA=2, shrinkB=2))

# ---- 流程圖 ----
fig, ax = plt.subplots(figsize=(13, 4.2)); ax.set_xlim(0, 13); ax.set_ylim(0, 4.2); ax.axis('off')
steps = [('① 資料蒐集', '司法院裁判書系統\n22 地院 × 95 個月\n逐月查詢下載全文', '#dbeafd'),
         ('② 欄位抽取', 'Regex 解析主文/事實\n國字數字→阿拉伯數字\n刑度統一換算為「日」', '#dbeafd'),
         ('③ 資料清洗', '排除加重竊盜、未遂\n數罪併罰、多名被告\n舊法案件、極端值', '#dbeafd'),
         ('④ 特徵工程', 'NumPy：log 金額、標準化\n16 項情狀、經濟、標的\n法院索引、文字 bigram', '#fde3d4'),
         ('⑤ 模型訓練', '線性／交互作用迴歸\nk-NN、森林、LightGBM\nPyTorch ANN＋集成', '#fde3d4'),
         ('⑥ 分析與比較', '測試集評估\n法院固定效果\n同金額反事實模擬', '#d3f3ea')]
for i, (t, d, c) in enumerate(steps):
    x = 1.1 + i * 2.15
    box(ax, x, 3.3, 1.9, 0.7, t, c, fs=12, bold=True)
    box(ax, x, 1.75, 1.9, 1.85, d, '#f7f7f7', ec='#dddddd', fs=9.5)
    if i < len(steps) - 1: arrow(ax, x + 0.97, 3.3, x + 1.18, 3.3)
ax.text(0.15, 0.25, '藍：資料處理（Python re / NumPy / pandas）   橘：建模（NumPy / scikit-learn / PyTorch）   綠：結果分析（statsmodels / SciPy）', fontsize=9.5, color='#555555')
save(fig, 'fig00_pipeline.png')

# ---- ANN 架構圖 ----
fig, ax = plt.subplots(figsize=(13, 5.2)); ax.set_xlim(0, 13); ax.set_ylim(0, 5.2); ax.axis('off')
box(ax, 1.45, 4.1, 2.6, 0.95, '案件特徵 x（30 維）\nlog 金額、16 項情狀、\n經濟狀況、竊取標的…', '#dbeafd', fs=9.2)
box(ax, 1.45, 2.6, 2.6, 0.95, '法院代碼 c\n→ Embedding(22, d)', '#fde3d4', fs=9.5)
box(ax, 1.45, 1.1, 2.6, 0.95, '犯罪事實文字\n→ 字元 bigram 雜湊\n→ EmbeddingBag(131072, 32)', '#d3f3ea', fs=9.2)
box(ax, 3.9, 2.6, 1.3, 3.6, 'Concat\n串接', '#eeeeee', fs=10.5, bold=True)
for y in [4.1, 2.6, 1.1]: arrow(ax, 2.77, y, 3.22, 2.6 + (y - 2.6) * 0.6)
box(ax, 5.9, 2.6, 1.9, 2.4, '隱藏層\nLinear\nBatchNorm\nReLU\nDropout', '#e9e4fb', fs=10)
box(ax, 8.0, 2.6, 1.9, 2.4, '隱藏層（可多層）\nLinear\nBatchNorm\nReLU\nDropout', '#e9e4fb', fs=10)
arrow(ax, 4.57, 2.6, 4.93, 2.6); arrow(ax, 6.87, 2.6, 7.03, 2.6)
box(ax, 10.6, 3.6, 2.4, 1.0, '迴歸頭 Linear→1\n預測 log(1+刑度日數)\nLoss：MSE', '#dbeafd', fs=9.5)
box(ax, 10.6, 1.6, 2.4, 1.0, '分類頭 Linear→3\n罰金／拘役／有期徒刑\nLoss：Cross-Entropy', '#fde3d4', fs=9.5)
arrow(ax, 8.97, 2.9, 9.38, 3.5); arrow(ax, 8.97, 2.3, 9.38, 1.7)
ax.text(10.6, 0.45, '總 Loss = MSE + λ × CE（λ 由超參數搜尋決定）\n優化器 AdamW、Early stopping', ha='center', fontsize=9.5, color='#555555')
ax.text(5.9, 4.6, 'Shared trunk（共享主幹）', fontsize=11, ha='left', fontweight='bold', color='#555555')
save(fig, 'fig00_ann_arch.png')
