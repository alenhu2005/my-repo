"""共用繪圖樣式：思源黑體 + 一致的色票（categorical 依固定順序指派）"""
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager as fm
import glob, os

for f in glob.glob('/root/.fonts/*.otf'):
    fm.fontManager.addfont(f)
plt.rcParams.update({
    'font.family': 'Noto Sans CJK TC', 'font.size': 11, 'axes.unicode_minus': False,
    'axes.spines.top': False, 'axes.spines.right': False, 'axes.edgecolor': '#999999',
    'axes.labelcolor': '#333333', 'xtick.color': '#555555', 'ytick.color': '#555555',
    'axes.grid': True, 'grid.color': '#e6e6e6', 'grid.linewidth': 0.8, 'axes.axisbelow': True,
    'figure.dpi': 100, 'savefig.dpi': 200, 'savefig.bbox': 'tight', 'axes.titleweight': 'bold',
    'axes.titlesize': 13, 'legend.frameon': False, 'lines.linewidth': 2,
})
SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
BLUE_RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e']
DIVERGING = ('#2370cd', '#efefef', '#dc3c3d')
GRAY = '#9c9c9c'
TEXT = '#191919'
PEN_COLORS = {'罰金': SERIES[2], '拘役': SERIES[0], '有期徒刑': SERIES[1]}
REGION_ORDER = ['北部', '中部', '南部', '東部', '離島']
REGION_COLORS = dict(zip(REGION_ORDER, SERIES[:5]))
FIG = os.path.join(os.path.dirname(__file__), '..', 'figures')
os.makedirs(FIG, exist_ok=True)

def save(fig, name):
    fig.savefig(os.path.join(FIG, name), facecolor='white')
    plt.close(fig)
