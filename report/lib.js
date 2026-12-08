// 共用：讀取分析結果與格式化工具
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'output');
const FIG = path.join(ROOT, 'figures');

function readJSON(f) { return JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')); }
function readCSV(f, dir = OUT) {
  const txt = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '');
  const lines = txt.trim().split(/\r?\n/);
  const parse = (l) => { const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) { const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out; };
  const head = parse(lines[0]);
  return lines.slice(1).map(l => { const v = parse(l); const o = {}; head.forEach((h, i) => o[h] = v[i]); return o; });
}
const S = readJSON('stats.json');
const E = readJSON('stats_extra.json');
const M = readJSON('model_stats.json');
const DY = readJSON('day_model.json');
const DG = readJSON('detail_gain.json');
const funnel = readCSV('funnel.csv', path.join(ROOT, 'data', 'processed'));
const modelRes = readCSV('model_results.csv');
const hp = readCSV('ann_hyperparam_search.csv');
const testEx = readCSV('test_examples.csv');
const quick = readCSV('quick_table.csv');
const courtFE = readCSV('court_effects.csv');
const cf = readCSV('court_counterfactual.csv');
const fixedAmt = readCSV('fixed_amount_pred.csv');

const n0 = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 });
const n1 = (x) => Number(x).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (x) => Number(x).toFixed(2);
const n3 = (x) => Number(x).toFixed(3);
const pct = (x, d = 1) => (Number(x) * 100).toFixed(d) + '%';
const sgn = (x, d = 0) => (Number(x) >= 0 ? '+' : '−') + Math.abs(Number(x)).toFixed(d);
const pfmt = (p) => (Number(p) < 0.001 ? 'p < 0.001' : 'p = ' + Number(p).toFixed(3));

// 衍生數字
const D = {};
D.nRaw = Number(funnel[0].after);
D.nClean = S.n_clean;
D.courtList = Object.entries(S.court_effects).map(([k, v]) => ({ code: k, ...v })).sort((a, b) => a.pct - b.pct);
D.bigCourts = D.courtList.filter(c => c.n >= 300);
D.lenient = D.bigCourts[0];
D.strict = D.bigCourts[D.bigCourts.length - 1];
D.results = Object.fromEntries(modelRes.map(r => [r[''], r]));
D.ann = M.compare.ann;
D.lin = M.compare.lin;
D.bestHP = M.best_hp;
module.exports = { readCSV, S, E, M, D, DY, DG, funnel, modelRes, hp, testEx, quick, courtFE, cf, fixedAmt, FIG, ROOT, OUT, n0, n1, n2, n3, pct, sgn, pfmt };
