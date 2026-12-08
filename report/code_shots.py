"""
code_shots.py — 產生簡報用的「程式碼截圖」（第一步：HTML）

每段程式碼都直接從 src/ 的原始檔中，以「標記字串」找出起始行再往下取 n 行，
所以行號永遠是真實檔案中的行號；程式修改後重跑即可更新。
重點行以金色編號標出，編號對應的實際行號寫入 output/code_shots.json，供 build_pptx.js 說明「第 N 行」。
第二步由 code_shots.js 以 Playwright 截圖成 figures/code_*.png。
"""
import os, json, html, re
from pygments import highlight
from pygments.lexers import PythonLexer, JavascriptLexer
from pygments.formatters import HtmlFormatter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUTDIR = os.path.join(ROOT, 'report', 'code_html'); os.makedirs(OUTDIR, exist_ok=True)

# id: (檔案, [(起始標記, 行數), ...], [重點行標記, ...])
SPECS = {
    'scrape':     ('src/01_scrape.py', [('def query(court, y, m', 1), ('data = dict(tokens())', 1), ("'jud_title': '竊盜'", 1), ('r = session().post', 2), ('q = mq.group(1)', 5)], ['data = dict(tokens())', "'jud_title': '竊盜'", 'session().post(', 'qryresultlst\\.aspx', "re.search(r'共"]),
    'regex':      ('src/02_parse.py', [("m = re.search(r'處有期徒刑", 17)], ["r'處有期徒刑", "r'處拘役", "r'處罰金", 'out[\'pen_type\'] = \'罰金\'', "折算"]),
    'cn2num':     ('src/textnum.py', [('def cn2num(s)', 1), ('s = s.translate(FW)', 18)], ['s.translate(FW)', "if '萬' in s", 'v = _small(a)', 'return total + v']),
    'cn2num_small': ('src/textnum.py', [("if re.fullmatch(r'\\d+", 2), ('total, cur = 0, None', 18)], ["re.fullmatch(r'\\d+", 'if ch in CN_DIGIT', 'total += (cur if cur', 'total += cur']),
    'amount':     ('src/02_parse.py', [("t = re.sub(r'附錄", 13)], ["re.sub(r'附錄", 're.finditer(r\'(%s|%s|%s)', 'if re.search(BAD_CTX, pre)', 'totals.append(v)', 'items.append(v)']),
    'amount2':    ('src/02_parse.py', [('    if totals:', 14)], ['return max(totals', 'sum(sorted(set(items)))), \'items\'', "犯罪所得"]),
    'recid':      ('src/02_parse.py', [("rec['recid_main'] = '累犯' in", 6)], ["rec['recid_main']", 'pos = bool(', 'neg = bool(', "rec['recidivist'] ="]),
    'detail':     ('src/02_parse.py', [('SENT_WORDS = re.compile', 1), ('DETAIL = {', 14), ('def body_without_sentence', 3)], ['SENT_WORDS = re.compile', "'continuous':", "'recycle':", "return '。'.join"]),
    'funnel':     ('src/03_clean.py', [('def step(name, mask', 6), ("step('排除加重竊盜'", 9)], ['def step(', 'df = df[mask]', "step('排除加重竊盜'", "step('單一被告單一罪'", "step('適用新法：未依舊法'"]),
    'convert':    ('src/03_clean.py', [('# 統一刑度', 14)], ['rate = df.conv_rate', 'df.prison_m * 30', 'quantile(0.995)', "np.log10(df.amount)", 'np.log1p(df.sent_days)']),
    'features':   ('src/05_model.py', [('la = df.log_amount.to_numpy', 8)], ['la_mu, la_sd =', 'z = (la - la_mu)', '(df.econ == e)', 'C1 = np.eye']),
    'split':      ('src/05_model.py', [('rng = np.random.default_rng(42)', 7)], ['perm = rng.permutation', 'tr, va, te =', 'mu, sd = X[tr]', 'Xs = ((X - mu)']),
    'linear':     ('src/05_model.py', [('def np_ridge(A, y', 11), ("for name, A in [('nocourt'", 2)], ['np.linalg.solve', 'E = np.exp(Z)', 'W -= lr', 'beta = np_ridge(A[tr]']),
    'inter':      ('src/05_model.py', [('PAIRS = list(itertools', 13)], ['itertools.combinations', 'Xs_[:, [i]] * Xs_[:, [j]]', 'for lam in', 'if best is None or v < best[0]']),
    'lgb':        ('src/05_model.py', [('SPACE = {', 14)], ['SPACE = {', 'lgb.early_stopping(100', 'for it in range(16)', 'random.choice(v)', 'LGB_HP = sorted']),
    'ann':        ('src/05_model.py', [('class SentencingNet(nn.Module)', 16)], ['nn.Embedding(n_court', 'nn.Linear(d_in, h), nn.BatchNorm1d', 'self.head_reg = ', 'torch.cat(h, 1)']),
    'train':      ('src/05_model.py', [('def run(model, idx, train=False', 15)], ['np.random.permutation(idx)', 'F.mse_loss(pr, Yr[b]) + lam', 'loss.backward()', 'tot += (F.mse_loss']),
    'fit':        ('src/05_model.py', [('def fit(hp, seed=42', 1), ('torch.manual_seed(seed); np.random.seed', 15)], ['torch.manual_seed(seed)', 'torch.optim.AdamW', 'ReduceLROnPlateau', 'if lva < best - 1e-4', 'if wait >= patience']),
    'search':     ('src/05_model.py', [("ANN_SPACE = {'hidden'", 12)], ["ANN_SPACE = {", 'for it in range(24)', 'max_epochs=60, patience=6', "sort_values('val_loss')"]),
    'ensemble':   ('src/05_model.py', [('ann_models, ann_infos = [], []', 3), ('allr, allp = zip(', 2), ('cand = [n for n in results', 3)], ['for sd_ in [42, 1, 2, 3, 4]', 'np.mean(allr, 0)', 'ENS = sorted(cand', "evaluate('M5 綜合集成'"]),
    'day':        ('src/05e_day_model.py', [('t = np.round(df.sent_days', 5), ('W_LGB = 0.5', 2)], ['vc = pd.Series(t[tr])', 'lab = np.abs(', 'acc = lambda pr', 'pM = W_LGB']),
    'ols':        ('src/04_analysis.py', [('m0 = smf.ols(', 4)], ['m0 = smf.ols', 'm1 = smf.ols', 'an = sm.stats.anova_lm']),
    'eb':         ('src/04b_extra.py', [('sigma2 = float(np.average', 6)], ['sigma2 = ', 'tau2 = ', "g['shrink'] = ", "g['eb'] = "]),
    'boot':       ('src/05b_model_figs.py', [('yt_d = np.expm1(y_reg[te]); e_lin', 3), ("'mae_diff_ci':", 1)], ['e_lin = np.abs', 'bs.integers(0, len(te), len(te))', 'wilcoxon(e_lin, e_ann)', 'np.percentile(boot, 2.5)']),
    'perm':       ('src/05b_model_figs.py', [('for g, cols in GROUPS.items()', 12)], ['for rep in range(3)', 'rng.permutation(len(te))', "Xa[:, cols] = Xte[perm_]", "'ann_mae': ra[0] - base_a[0]"]),
    'web':        ('docs/index.html', [('function annOne(net, xs, ci)', 5), ('function walk(t, x)', 1), ('function mLGB(xt)', 5)], ['let h = [...xs, ...net.emb[ci]]', 'Math.max(0, (dot(row, h)', 'function walk(t, x)', 'raw[i % 3] += walk']),
}
FILE_LABEL = {'src/01_scrape.py': '01_scrape.py', 'docs/index.html': 'docs/index.html'}

STYLE = 'one-dark'
fmt = HtmlFormatter(style=STYLE, nowrap=True)
css = fmt.get_style_defs('.code')
manifest = {}
for key, (path, ranges, marks) in SPECS.items():
    lines = open(os.path.join(ROOT, path), encoding='utf-8').read().split('\n')
    lexer = JavascriptLexer() if path.endswith('.html') else PythonLexer()
    blocks, used = [], []
    for marker, n in ranges:
        idx = next((i for i, l in enumerate(lines) if marker in l), None)
        assert idx is not None, f'{key}: 找不到標記 {marker!r} in {path}'
        blocks.append((idx + 1, lines[idx:idx + n]))
    # 重點行：依序在各區塊中找第一個符合的行
    mark_lines = []
    for mk in marks:
        hit = None
        for start, bl in blocks:
            for j, l in enumerate(bl):
                if mk in l and (start + j) not in mark_lines:
                    hit = start + j; break
            if hit: break
        assert hit is not None, f'{key}: 找不到重點行 {mk!r}'
        mark_lines.append(hit)
    mark_lines.sort()   # 編號依由上而下的行序
    rows = []
    for bi, (start, bl) in enumerate(blocks):
        if bi > 0:
            rows.append('<div class="row gap"><span class="ln">⋮</span><span class="mk"></span><span class="src"></span></div>')
        hl = highlight('\n'.join(bl) + '\n', lexer, fmt).rstrip('\n').split('\n')
        hl += [''] * (len(bl) - len(hl))
        for j, h in enumerate(hl[:len(bl)]):
            ln = start + j
            badge = f'<span class="badge">{mark_lines.index(ln) + 1}</span>' if ln in mark_lines else ''
            rows.append(f'<div class="row{" hit" if ln in mark_lines else ""}"><span class="ln">{ln}</span><span class="mk">{badge}</span><span class="src">{h or " "}</span></div>')
    first, last = blocks[0][0], blocks[-1][0] + len(blocks[-1][1]) - 1
    title = f'{FILE_LABEL.get(path, os.path.basename(path))}　第 {first}–{last} 行'
    page = f'''<!DOCTYPE html><html><head><meta charset="utf-8"><style>
{css}
body {{ margin: 0; background: transparent; }}
.win {{ width: 880px; background: #282c34; border-radius: 12px; overflow: hidden; font-family: 'JetBrains Mono', 'Noto Sans CJK TC', monospace; }}
.bar {{ height: 38px; background: #21252b; display: flex; align-items: center; padding: 0 16px; gap: 8px; }}
.dot {{ width: 12px; height: 12px; border-radius: 50%; }}
.title {{ color: #9da5b4; font-size: 15px; margin-left: 14px; font-family: 'Noto Sans CJK TC', sans-serif; }}
.body {{ padding: 12px 0 14px; }}
.row {{ display: grid; grid-template-columns: 54px 30px 1fr; font-size: 18px; line-height: 28px; }}
.row.hit {{ background: rgba(200, 150, 46, 0.16); }}
.ln {{ color: #5c6370; text-align: right; padding-right: 10px; user-select: none; }}
.row.hit .ln {{ color: #c8962e; }}
.mk {{ display: flex; align-items: flex-start; justify-content: center; padding-top: 3px; }}
.badge {{ width: 22px; height: 22px; border-radius: 50%; background: #c8962e; color: #fff; font: bold 14px/22px 'Noto Sans CJK TC', sans-serif; text-align: center; }}
.src {{ color: #abb2bf; font-variant-ligatures: none; font-feature-settings: 'liga' 0, 'calt' 0; white-space: pre-wrap; word-break: break-all; padding-right: 16px; }}
.gap .ln {{ color: #5c6370; }}
</style></head><body><div class="win"><div class="bar"><span class="dot" style="background:#ff5f56"></span><span class="dot" style="background:#ffbd2e"></span><span class="dot" style="background:#27c93f"></span><span class="title">{html.escape(title)}</span></div>
<div class="body code">{''.join(rows)}</div></div></body></html>'''
    open(os.path.join(OUTDIR, f'{key}.html'), 'w', encoding='utf-8').write(page)
    manifest[key] = {'file': path, 'first': first, 'last': last, 'marks': mark_lines, 'title': title}
json.dump(manifest, open(os.path.join(ROOT, 'output', 'code_shots.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(manifest), 'snippets')
