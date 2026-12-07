// build_pptx.js — 期末報告簡報
const fs = require('fs');
const path = require('path');
const pptxgen = require('pptxgenjs');
const sizeOf = require('image-size');
const L = require('./lib');
const { S, E, M, D, DY, funnel, testEx, n0, n1, n2, n3, pct, sgn, pfmt, FIG } = L;
const PRE = JSON.parse(fs.readFileSync(path.join(L.OUT, 'preprocess.json'), 'utf8'));
const qa = JSON.parse(fs.readFileSync(path.join(L.OUT, 'manual_check.json'), 'utf8'));
const { applyTheme } = require('/root/.claude/skills/synced/ffb31e31-ded7-4821-b5b5-b0fd2d82105c_3218ada9-c005-4c98-be1a-ebf7a84ae7a0/pptx/scripts/apply_theme.js');

const TITLE = '臺灣各地方法院普通竊盜罪竊取金額與量刑差異之分析及人工神經網路預測';
const NAMED = process.env.NAMED === '1';
const VER = NAMED ? '實名版' : '匿名版';
const FONT = 'Microsoft JhengHei';
const THEME = { name: 'Judgment', headFontFace: FONT, bodyFontFace: FONT,
  colors: { dk1: '1B1F2A', lt1: 'FFFFFF', dk2: '1E2A44', lt2: 'F3F5F9', accent1: 'C8962E', accent2: '2E5C8A', accent3: '7A8CA5',
    accent4: 'C0504D', accent5: '3C8D6E', accent6: '8E6BB8', hlink: '2E5C8A', folHlink: '7A8CA5' } };
const HEX = THEME.colors;

const WEB_URL = 'https://alenhu2005.github.io/my-repo/';
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
pres.title = TITLE; pres.author = '期末專題';
const C = pres.SchemeColor;
const W = 13.333, H = 7.5, MX = 0.6;

// ---------- 版面 (layouts) ----------
pres.defineSlideMaster({ title: 'TITLE', background: { color: HEX.dk2 }, objects: [
  { placeholder: { options: { name: 'title', type: 'title', x: 0.9, y: 2.0, w: 11.5, h: 2.0, fontSize: 34, bold: true, color: C.background1, valign: 'top', fontFace: FONT }, text: '' } },
  { placeholder: { options: { name: 'body', type: 'body', x: 0.9, y: 4.3, w: 11.5, h: 1.4, fontSize: 16, color: C.accent3, valign: 'top', fontFace: FONT }, text: '' } },
] });
pres.defineSlideMaster({ title: 'SECTION', background: { color: HEX.dk2 }, objects: [
  { placeholder: { options: { name: 'title', type: 'title', x: 0.9, y: 3.0, w: 11.5, h: 1.2, fontSize: 40, bold: true, color: C.background1, fontFace: FONT }, text: '' } },
  { placeholder: { options: { name: 'body', type: 'body', x: 0.9, y: 4.25, w: 11.5, h: 1.0, fontSize: 18, color: C.accent1, fontFace: FONT }, text: '' } },
] });
pres.defineSlideMaster({ title: 'CONTENT', background: { color: HEX.lt1 }, margin: [0.5, 0.6, 0.5, 0.6],
  slideNumber: { x: 12.35, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: HEX.accent3, fontFace: FONT },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: MX, y: 0.35, w: W - 2 * MX, h: 0.8, fontSize: 28, bold: true, color: C.text2, valign: 'middle', align: 'left', fontFace: FONT }, text: '' } },
    { text: { text: '竊盜量刑分析｜期末專題', options: { x: MX, y: 7.0, w: 6, h: 0.3, fontSize: 10, color: HEX.accent3, fontFace: FONT } } },
  ] });

let secName = '';
function section(title, sub) {
  secName = title; pres.addSection({ title });
  const s = pres.addSlide({ masterName: 'SECTION', sectionTitle: secName });
  s.addText(title, { placeholder: 'title' }); if (sub) s.addText(sub, { placeholder: 'body' });
  return s;
}
function content(title) {
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: secName });
  s.addText(title, { placeholder: 'title' });
  return s;
}
function img(s, file, x, y, maxW, maxH, alt) {
  const fp = path.join(FIG, file); const d = sizeOf(fs.readFileSync(fp));
  let w = maxW, h = w * d.height / d.width;
  if (h > maxH) { h = maxH; w = h * d.width / d.height; }
  const ox = x + (maxW - w) / 2;
  s.addImage({ path: fp, x: ox, y, w, h, altText: alt || file, objectName: file });
  return { x: ox, y, w, h };
}
function bullets(s, items, x, y, w, h, fs = 15) {
  s.addText(items.map((t, i) => {
    const parts = String(t).split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
    return parts.map((p, j) => ({ text: p.replace(/\*\*/g, ''), options: { bold: p.startsWith('**'), color: p.startsWith('**') ? HEX.dk2 : HEX.dk1,
      bullet: j === 0 ? { indent: 16 } : undefined, breakLine: j === parts.length - 1 && i < items.length - 1, paraSpaceAfter: 8 } }));
  }).flat(), { x, y, w, h, fontSize: fs, valign: 'top', fontFace: FONT, isTextBox: true, margin: 4 });
}
function stat(s, x, y, w, big, label, color = HEX.accent1) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h: 1.45, fill: { color: HEX.lt2 }, line: { color: HEX.lt2 }, rectRadius: 0.08, objectName: 'stat-bg' });
  s.addText(big, { x: x + 0.15, y: y + 0.12, w: w - 0.3, h: 0.75, fontSize: 30, bold: true, color, fontFace: FONT, isTextBox: true, margin: 0, valign: 'middle' });
  s.addText(label, { x: x + 0.15, y: y + 0.88, w: w - 0.3, h: 0.45, fontSize: 12, color: HEX.dk1, fontFace: FONT, isTextBox: true, margin: 0, valign: 'top' });
}
function card(s, x, y, w, h, head, text, num, tfs = 13) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: HEX.lt2 }, line: { color: 'DDE2EA', width: 0.75 }, rectRadius: 0.08 });
  if (num) {
    s.addShape(pres.shapes.OVAL, { x: x + 0.2, y: y + 0.22, w: 0.5, h: 0.5, fill: { color: HEX.accent1 }, line: { color: HEX.accent1 } });
    s.addText(String(num), { x: x + 0.2, y: y + 0.22, w: 0.5, h: 0.5, fontSize: 16, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', isTextBox: true, margin: 0, fontFace: FONT });
  }
  const tx = num ? x + 0.85 : x + 0.25;
  s.addText(head, { x: tx, y: y + 0.18, w: x + w - tx - 0.2, h: 0.55, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, valign: 'middle', fontFace: FONT });
  s.addText(text, { x: x + 0.25, y: y + 0.85, w: w - 0.5, h: h - 1.0, fontSize: tfs, color: HEX.dk1, isTextBox: true, margin: 0, valign: 'top', fontFace: FONT });
}
function table(s, head, rows, x, y, w, colW, fs = 12) {
  const hdr = head.map(t => ({ text: String(t), options: { bold: true, color: 'FFFFFF', fill: { color: HEX.dk2 }, align: 'center', valign: 'middle' } }));
  const body = rows.map((r, ri) => r.map((t, ci) => ({ text: String(t), options: { color: HEX.dk1, fill: { color: ri % 2 ? HEX.lt2 : 'FFFFFF' }, align: ci === 0 ? 'left' : 'center', valign: 'middle' } })));
  s.addTable([hdr, ...body], { x, y, w, colW, fontSize: fs, fontFace: FONT, border: { type: 'solid', pt: 0.5, color: 'D0D6E0' }, margin: 0.05, rowH: 0.34 });
}
const note = (s, t) => s.addNotes(t);

// 常用數字
const R = D.results; const C2 = M.compare; const ts = M.test_stats;
const linR = R[D.lin], annR = R[D.ann];
const fixedPred = E.fixed_amount_pred; const fxNames = Object.keys(fixedPred);
const kwBins = Object.entries(E.kw_by_amount_bin); const nSig = kwBins.filter(([, v]) => v.p < 0.05).length;
const ciExcl0 = C2.mae_diff_ci[0] > 0 || C2.mae_diff_ci[1] < 0;
const share = S.pen_share;

// ===== 1. 封面 =====
pres.addSection({ title: '封面' }); secName = '封面';
let s = pres.addSlide({ masterName: 'TITLE', sectionTitle: secName });
s.addText(TITLE, { placeholder: 'title' });
s.addText(`期末專題報告（${VER}）｜資料期間 2019/01–2026/11｜判決書 ${n0(D.nRaw)} 筆\n報告人：＿＿＿＿＿＿　　指導教師：＿＿＿＿＿＿`, { placeholder: 'body' });
note(s, '開場：本報告以 11 萬多筆判決書，分析普通竊盜罪的竊取金額與量刑關係，並比較各地方法院的差異，最後用 PyTorch 人工神經網路做刑度預測。');

// ===== 2. 研究問題 =====
pres.addSection({ title: '研究簡介' }); secName = '研究簡介';
s = content('研究問題：偷同樣金額，會判得一樣重嗎？');
const qs = [['金額與刑度', '竊取金額越高，刑度增加多少？'], ['趨勢', '2019–2026 年全國及各區域的量刑趨勢？'], ['各法院差異', '偷同樣金額，在不同地院判得一樣嗎？'], ['ANN 預測', '人工神經網路能否預測刑度？和線性迴歸差在哪？']];
qs.forEach(([h, t], i) => card(s, MX + i * 3.08, 1.6, 2.88, 2.5, h, t, i + 1));
s.addText('研究範圍', { x: MX, y: 4.45, w: 4, h: 0.4, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, ['**罪名**：刑法第 320 條第 1 項普通竊盜（排除加重竊盜、未遂）', '**法院**：全國 22 所地方法院第一審判決', '**期間**：2019/01–2026/11；只保留適用 2019 年修正後新法的判決', '**單位**：單一被告、單一竊盜罪'], MX, 4.9, 12, 1.9, 15);
note(s, '四個研究問題，其中第三個「偷同樣金額，各地院判得一樣嗎」是本研究的核心。');

// ===== 3. 報告發想 =====
s = content('報告發想：為什麼選竊盜判決');
card(s, MX, 1.5, 3.9, 2.4, '量刑一致性', '新聞常見「偷一顆蛋被判拘役」「換法官就判不一樣」。量刑是否一致，影響人民對司法的信任。');
card(s, MX + 4.1, 1.5, 3.9, 2.4, '普通竊盜最適合', '案件量大（每年上萬件）、案情單純、金額可量化，法定刑從罰金到 5 年徒刑，裁量空間大。');
card(s, MX + 8.2, 1.5, 3.9, 2.4, '課程技能的綜合練習', '原始文字 → 資料清洗（regex、NumPy）→ 特徵工程 → 預測模型 → PyTorch 深度學習。');
s.addText('兩個重要的設計決定', { x: MX, y: 4.25, w: 6, h: 0.4, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, ['**排除加重竊盜（§321）**：法定刑 6 月以上，不能判拘役或罰金，量刑基準完全不同', '**只看新法**：§320 於 2019/5/29 修正，罰金上限由 1.5 萬提高到 50 萬元；修法前犯罪的案件會適用舊法，必須排除以免新舊混雜'], MX, 4.75, 12, 2, 15);

s = content('與司法院「事實型量刑資訊系統」的差異');
s.addText('系統可設定年度、法條（§320 I / 未遂 / §321）、法院、7 類量刑因子，查詢相近判決的量刑分布', { x: MX, y: 1.3, w: W - 2 * MX, h: 0.45, fontSize: 15, color: HEX.dk1, isTextBox: true, margin: 0, fontFace: FONT });
table(s, ['', '司法院事實型量刑資訊系統', '本研究'], [
  ['定位', '查詢工具：個案找相近判決', '實證研究：檢驗各地院是否一致＋預測模型'],
  ['法院比較', '手動設定條件、逐院查詢比對', '一次估計全部地院差異＋信賴區間＋檢定'],
  ['樣本數', '條件越多，符合判決越少', '迴歸／ANN 共同估計，不切碎樣本'],
  ['竊取金額', '分級，最低一級「未滿1萬元」', '實際金額（元），可分出1萬以下差異'],
  ['新舊法', '只能依年度篩選', '依全文排除適用舊法的判決'],
  ['驗證', '呈現分布', '測試集誤差、時間外推'],
], MX, 1.9, W - 2 * MX, [1.8, 4.9, 5.4], 14);
s.addText('系統是「查個案行情」；本研究是「系統性檢驗各法院量刑一致性」，兩者互補', { x: MX, y: 6.0, w: W - 2 * MX, h: 0.5, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
note(s, '老師可能會問和司法院量刑系統的差別：系統可以篩法院，但要自己逐院查、條件多樣本就少；我們用模型一次控制所有條件比較全部法院，並提供統計檢定與預測驗證。');

const SB = E.sys_bracket; const fbk = Object.keys(SB.fine_bins);
s = content('關鍵差異：系統的金額分級太粗');
img(s, 'fig28_sys_bracket.png', MX, 1.35, 8.6, 3.75, '金額分級比較');
stat(s, 9.5, 1.45, 3.2, pct(SB.below10k, 0), '樣本落在系統「未滿 1 萬元」同一級');
stat(s, 9.5, 3.1, 3.2, `${n0(SB.fine_bins[fbk[0]].median)} → ${n0(SB.fine_bins[fbk[fbk.length - 1]].median)} 日`, '同一級內：<100 元 vs 3千–1萬元 刑度中位數', HEX.accent2);
bullets(s, ['系統金額選項：未滿1萬、1–3萬、3–5萬…100萬以上', '普通竊盜多是小額：「偷 50 元」和「偷 9,000 元」在系統是同一級', '本研究用實際金額，看得出 1 萬元以下的量刑梯度'], MX, 5.3, 12.1, 1.6, 15);
note(s, '使用者提供的系統截圖顯示，財物價值最低一級是未滿一萬元；但我們的樣本約八成多都在這一級，而這一級內部刑度差了好幾倍。');

// ===== 4. 資料來源 =====
s = content('資料來源：司法院裁判書系統');
stat(s, MX, 1.5, 2.9, n0(D.nRaw), '下載判決書（筆）');
stat(s, MX + 3.1, 1.5, 2.9, '22', '地方法院（逐院查詢）', HEX.accent2);
stat(s, MX + 6.2, 1.5, 2.9, '95', '個月（2019/01–2026/11）', HEX.accent2);
stat(s, MX + 9.3, 1.5, 2.9, n0(D.nClean), '清洗後分析樣本（筆）', HEX.accent5);
table(s, ['查詢欄位', '設定'], [['案件類別', '刑事'], ['裁判案由', '竊盜'], ['主文', '犯竊盜罪（「犯加重竊盜罪」不會命中）'], ['期間', '逐月查詢（單次上限 500 筆）'], ['離島三院', '主文欄未建索引 → 只用案由查詢']], MX, 3.3, 6.3, [1.6, 4.7], 13);
bullets(s, ['ASP.NET 表單：先取 __VIEWSTATE，再 POST 查詢', '取得結果代碼 q → 逐頁讀清單 → 下載全文', 'Python requests、6 執行緒、失敗重試、可續傳', '每個「法院×月份」存成一個 JSON'], 7.3, 3.3, 5.4, 3, 14);
note(s, '司法院資料開放平臺從執行環境連不上，所以改用程式自動查詢裁判書系統。');

// ===== 如何清洗 =====
section('如何清洗', '從 11 萬份判決全文到結構化資料表');
s = content('前處理流程總覽');
img(s, 'fig00_pipeline.png', MX, 1.4, W - 2 * MX, 4.2, '研究流程圖');
bullets(s, ['**02_parse.py** 負責抽取欄位並標記旗標；**03_clean.py** 依序套用排除條件 → 可清楚報告每一步刪了多少'], MX, 5.85, 12, 0.9, 15);

const ex = PRE.example;
s = content('一份判決書如何變成一列資料');
s.addText('處理前：原始判決（節錄，姓名已遮蔽）', { x: MX, y: 1.35, w: 6, h: 0.4, fontSize: 15, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: MX, y: 1.8, w: 6.1, h: 3.3, fill: { color: HEX.lt2 }, line: { color: 'DDE2EA' }, rectRadius: 0.06 });
s.addText([{ text: '主文　', options: { bold: true, color: HEX.accent2 } }, { text: ex.main, options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
  { text: '犯罪事實　', options: { bold: true, color: HEX.accent2 } }, { text: ex.fact.slice(0, 165) + '……' }],
  { x: MX + 0.2, y: 1.95, w: 5.7, h: 3.0, fontSize: 13, color: HEX.dk1, valign: 'top', isTextBox: true, margin: 0, fontFace: FONT });
s.addText('處理後：結構化欄位', { x: 7.1, y: 1.35, w: 5.5, h: 0.4, fontSize: 15, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
const fl = ex.flags;
table(s, ['欄位', '值'], [['法院 / 區域', ex.court], ['案件字別', ex.case_word + '（簡易程序）'], ['刑種 / 刑度', `${ex.pen_type} / ${n1(ex.sent_days)} 日`], ['竊取金額', `${n0(ex.amount)} 元（${ex.amount_src}）`],
  ['log 金額 / log 刑度', `${n3(ex.log_amount)} / ${n3(ex.log_sent)}`], ['竊取標的', ex.item_cat], ['累犯 / 坦承 / 發還', `${+fl.recidivist} / ${+fl.confess} / ${+fl.returned}`], ['和解 / 商店行竊', `${+fl.settled} / ${+fl.supermarket}`]],
  7.1, 1.8, 5.6, [2.3, 3.3], 13);
bullets(s, ['主文 → 刑種、刑度（國字轉數字、換算成日）', '犯罪事實 → 金額、竊取標的', '理由 → 累犯、坦承、和解、發還等 15 個旗標'], MX, 5.35, 6.1, 1.5, 14);

s = content('文字正規化與型別轉換');
table(s, ['問題', '原文範例', '處理方式'], [['數字中間斷行', '現金3,⏎100元', '移除全部空白字元'], ['全形數字', '１，２００元', '全形轉半形'], ['插入語', '新臺幣（下同）700元', '正規表示式允許（下同）'],
  ['國字大寫', '拘役伍拾伍日、壹萬貳仟元', '自寫 cn2num() 轉換'], ['附錄法條', '50萬元以下罰金', '抽金額前先刪除'], ['裁判字號', 'TPDM,113,簡,241,20240131', '拆成法院、年度、字別、日期'], ['民國年', '113 年', '+1911 → 西元']],
  MX, 1.45, 7.4, [1.6, 2.9, 2.9], 13);
s.addText('cn2num()：國字 ↔ 數字', { x: 8.3, y: 1.45, w: 4.4, h: 0.4, fontSize: 15, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
table(s, ['原文', '結果'], [['拘役伍拾伍日', '55 日'], ['有期徒刑壹年貳月', '14 月'], ['新臺幣1萬2,000元', '12,000'], ['3.5萬元', '35,000'], ['一千五百元', '1,500']], 8.3, 1.95, 4.4, [2.6, 1.8], 13);
bullets(s, ['先以「萬」「億」切段，每段逐字累加「數字 × 單位」', '阿拉伯數字與國字可混用'], 8.3, 4.2, 4.4, 1.5, 13);

s = content('排除條件與清洗漏斗');
const fz = funnel.slice(1);
s.addChart(pres.charts.BAR, [{ name: '剩餘筆數', labels: funnel.map(f => f.step), values: funnel.map(f => Number(f.after)) }], {
  x: MX, y: 1.35, w: 7.4, h: 5.5, barDir: 'bar', catAxisOrientation: 'maxMin', chartColors: [HEX.accent2], showValue: true, dataLabelPosition: 'outEnd',
  dataLabelFormatCode: '#,##0', dataLabelFontSize: 10, dataLabelColor: HEX.dk1, catAxisLabelFontSize: 11, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' },
  catAxisLabelColor: HEX.dk1, catAxisLabelFontFace: '+mn-lt', dataLabelFontFace: '+mn-lt', showLegend: false, barGapWidthPct: 40 });
const big2 = [...fz].sort((a, b) => b.removed - a.removed).slice(0, 3);
s.addText('刪除最多的三步', { x: 8.3, y: 1.45, w: 4.4, h: 0.4, fontSize: 15, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, big2.map(f => `**${f.step}**（−${n0(f.removed)}）：${f.note}`), 8.3, 1.95, 4.4, 3.2, 13);
stat(s, 8.3, 5.3, 4.4, pct(D.nClean / D.nRaw), `保留率（${n0(D.nClean)} / ${n0(D.nRaw)}）`, HEX.accent5);

s = content('核心難題：抽出「竊取金額」');
card(s, MX, 1.4, 3.9, 2.0, '① 總額優先', '「合計／共計／總計……X 元」→ 取最大值', null);
card(s, MX + 4.1, 1.4, 3.9, 2.0, '② 逐項加總', '「價值／市價／現金……X 元」→ 相同數值去重後加總', null);
card(s, MX + 8.2, 1.4, 3.9, 2.0, '③ 主文犯罪所得', '前兩者都沒有 → 用「犯罪所得新臺幣 X 元沒收」', null);
table(s, ['判決原文片段', '結果', '原因'], [['每片價值60元，合計價值17,640元', '17,640', '總額優先'], ['現金3,100元……所竊之現金3,100元', '3,100', '相同數值只算一次'],
  ['價值分別為13,800元、18,800元', '32,600', '「分別為」全部納入'], ['和解並賠償新臺幣5,000元', '排除', '前文有「賠償、和解」'], ['以新臺幣壹仟元折算壹日', '排除', '前文有「折算」']], MX, 3.7, 8.2, [4.3, 1.3, 2.6], 13);
bullets(s, ['**情境排除**：金額前 12 字出現罰金、折算、賠償、變賣、匯款…即跳過', `金額可抽取率 ${pct(PRE.amount_rate_overall, 0)}；抽不到的多半是判決本身沒寫價值（如偷機車）`], 9.1, 3.7, 3.6, 3.0, 13);

s = content('刑度換算與新舊法判斷');
s.addText('刑度統一換算為「日」', { x: MX, y: 1.4, w: 6, h: 0.4, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
table(s, ['宣告刑', '換算'], [['有期徒刑 X 月', 'X × 30 日'], ['拘役 X 日', 'X 日'], ['罰金 X 元', 'X ÷ 易服勞役標準（多為 1,000 元/日）']], MX, 1.9, 5.9, [2, 3.9], 13);
bullets(s, ['刑度嚴重右偏 → 建模用 log(1 + 日數)'], MX, 3.5, 5.9, 0.8, 14);
s.addText('只保留適用新法的判決', { x: 6.9, y: 1.4, w: 6, h: 0.4, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
card(s, 6.9, 1.9, 5.8, 1.5, '第一層：判決日期', '判決日早於 2019/05/31（修法生效）→ 排除', 1);
card(s, 6.9, 3.6, 5.8, 1.9, '第二層：全文判斷', `修法後才判、但犯罪在修法前 → 法院「從舊從輕」適用舊法。全文出現「修正前刑法第320條」等 → 排除（${n0(funnel.find(f => f.step.includes('未依舊法')).removed)} 筆）`, 2);

s = content('缺失值、極端值與品質驗證');
img(s, 'fig27_missing_amount.png', MX, 1.35, 7.2, 4.3, '金額可抽取率');
bullets(s, ['**缺失值**：金額無法合理填補 → 完整案例分析；檢查各院缺失率差異（選樣偏誤）', '**極端值**：刪除金額前 0.5%、刑度限 1 日–7.5 年；金額為對數常態，不用原始尺度 IQR'], MX, 5.8, 7.2, 1.2, 13);
s.addText(`人工抽查（獨立驗證 ${qa.n_new} 筆）`, { x: 8.2, y: 1.4, w: 4.5, h: 0.4, fontSize: 15, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
table(s, ['欄位', '初版', '獨立驗證'], qa.items.map(i => [i.name, pct(i.v1 / qa.n, 0), pct(i.v3 / qa.n_new, 0)]), 8.2, 1.9, 4.5, [2.1, 1.2, 1.2], 13);

const VAL = JSON.parse(fs.readFileSync(path.join(L.OUT, 'system_validation.json'), 'utf8'));
s = content('外部驗證：與司法院量刑系統比對');
const PT = ['有期徒刑', '拘役', '罰金'];
s.addChart(pres.charts.BAR, [
  { name: '司法院系統', labels: PT, values: PT.map(k => VAL.system.rows[k].share * 100) },
  { name: '本研究', labels: PT, values: PT.map(k => VAL.ours_all[k].share * 100) }], {
  x: MX, y: 1.4, w: 6.6, h: 4.6, barDir: 'col', barGrouping: 'clustered', chartColors: ['9CA3AF', HEX.accent1], showValue: true, dataLabelPosition: 'outEnd',
  dataLabelFormatCode: '0.0"%"', dataLabelFontSize: 12, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' }, catAxisLabelFontSize: 14,
  catAxisLabelColor: HEX.dk1, catAxisLabelFontFace: '+mn-lt', dataLabelFontFace: '+mn-lt', showLegend: true, legendPos: 'b', legendFontSize: 13, legendFontFace: '+mn-lt',
  showTitle: true, title: '刑種比例（%）', titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: '+mn-lt', valAxisMinVal: 0 });
table(s, ['刑種', '系統平均', '本研究平均'], [['有期徒刑', VAL.system.rows['有期徒刑'].mean, n2(VAL.ours_all['有期徒刑'].mean) + '月'], ['拘役', VAL.system.rows['拘役'].mean, n1(VAL.ours_all['拘役'].mean) + '日'],
  ['罰金', VAL.system.rows['罰金'].mean, n0(VAL.ours_all['罰金'].mean) + '元']], 7.5, 1.5, 5.2, [1.6, 1.8, 1.8], 14);
bullets(s, [`條件：臺北地院、109–115 年、§320 I、審判中全部坦承（系統 ${n0(VAL.system.n)} 筆／本研究 ${n0(VAL.ours_all.n)} 筆）`, '刑種比例與平均刑度幾乎一致 → 自寫的抽取程式與官方 NLP 標註結果吻合', '筆數不同：統計單位不同（本研究只留單一被告單一罪）'], 7.5, 3.2, 5.2, 3.5, 13);
note(s, '這是用司法院系統做的外部驗證：同樣條件下，刑種比例差距約一個百分點，平均刑度幾乎相同。');

s = content('建模前處理：對數轉換、標準化、切分');
img(s, 'fig26_log_transform.png', MX, 1.35, 7.2, 4.6, '對數轉換前後');
const st = PRE.split_table;
bullets(s, [`偏態係數：金額 ${n1(PRE.skew.amount)} → ${n2(PRE.skew.log_amount)}；刑度 ${n1(PRE.skew.sent)} → ${n2(PRE.skew.log_sent)}`, 'z-score 標準化（只用訓練集的平均與標準差）', '法院：線性模型 one-hot、ANN 用 Embedding', '文字：字元 bigram → 雜湊 131,072 桶'], 8.1, 1.4, 4.6, 2.8, 13);
table(s, ['資料集', '筆數', '徒刑比例'], ['訓練集', '驗證集', '測試集'].map(k => [k + (k === '訓練集' ? ' 70%' : ' 15%'), n0(st[k].n), pct(st[k].prison)]), 8.1, 4.4, 4.6, [2, 1.3, 1.3], 13);

// ===== 訓練方式 =====
section('訓練方式', 'NumPy 線性模型、梯度提升樹與 PyTorch ANN');
s = content('預測任務與模型');
card(s, MX, 1.4, 5.9, 1.7, '迴歸：預測刑度', 'y = log(1 + 刑度日數)；評估時轉回「日」計算 MAE', 1);
card(s, MX, 3.3, 5.9, 1.7, '分類：預測刑種', '罰金／拘役／有期徒刑（3 類）；準確率、macro-F1', 2);
s.addText('多任務學習：兩個任務共用隱藏層，一次訓練', { x: MX, y: 5.25, w: 5.9, h: 0.5, fontSize: 14, color: HEX.accent2, bold: true, isTextBox: true, margin: 0, fontFace: FONT });
table(s, ['模型', '說明'], [['M0', '平均數 baseline（比較基準）'], ['M1', '線性迴歸（NumPy 手刻，含法院）'], ['M2', '交互作用迴歸（NumPy＋Ridge）'], ['M3', 'LightGBM（隨機搜尋調參）'], ['M4', 'ANN 集成（PyTorch，5 個種子）'], ['M5', '綜合集成（驗證集最佳 3 模型平均）'], ['M6', '天數分類（猜最可能判幾天）']], 6.9, 1.4, 5.8, [1.3, 4.5], 12.5);
s.addText('不使用判決年度：預測的是未來案件', { x: MX, y: 5.8, w: 5.9, h: 0.4, fontSize: 13, color: HEX.accent4, bold: true, isTextBox: true, margin: 0, fontFace: FONT });

s = content('ANN 架構（PyTorch）');
img(s, 'fig00_ann_arch.png', MX, 1.3, W - 2 * MX, 4.6, 'ANN 架構圖');
bullets(s, ['**Embedding**：讓量刑風格相近的法院在向量空間靠近', '**BatchNorm + Dropout**：穩定訓練、減少過度擬合', `**Loss** = MSE + ${D.bestHP.lam} × CrossEntropy；AdamW；Early stopping（patience 10）；5 個種子集成`], MX, 5.95, 12, 1.0, 13);

s = content('超參數搜尋與訓練過程');
table(s, ['#', '隱藏層', 'Dropout', '學習率', 'WD', 'Emb', 'Batch', '驗證 MAE'], M.hp_top.slice(0, 6).map((r, i) => [i + 1, r.hidden, r.dropout, r.lr, r.wd, r.d_court, r.batch, n2(r.val_MAE_days)]), MX, 1.5, 6.3, [0.4, 1.2, 0.8, 0.8, 0.8, 0.6, 0.7, 1], 11.5);
bullets(s, [`ANN 隨機搜尋 ${M.n_hp} 組：層數、寬度、Dropout、學習率、weight decay、Embedding、batch、λ`, `LightGBM 隨機搜尋 16 組；交互作用迴歸的 Ridge 係數也以驗證集選擇`, '只用驗證集選模，**測試集完全不參與**', `最佳 ANN：${D.bestHP.hidden.join('-')}／Dropout ${D.bestHP.dropout}／lr ${D.bestHP.lr}／Emb ${D.bestHP.d_court}`], MX, 4.2, 6.3, 2.7, 12.5);
img(s, 'fig10_training_curves.png', 7.1, 1.5, 5.6, 4.6, '訓練曲線');

// ===== 預測結果 =====
section('預測結果', '金額與刑度、模型比較、ANN 測試集表現');
s = content('金額越高，判得越重');
img(s, 'fig04_amount_vs_sentence.png', MX, 1.35, 8.6, 4.4, '金額與刑度');
stat(s, 9.5, 1.5, 3.2, `+${n0(S.amount_double_effect_pct)}%`, '金額加倍 → 刑度增加（控制其他因素）');
stat(s, 9.5, 3.15, 3.2, n2(S.spearman_amount_sent[0]), '金額與刑度 Spearman 相關', HEX.accent2);
bullets(s, [`拘役 ${pct(share['拘役'], 0)}、罰金 ${pct(share['罰金'], 0)}、徒刑 ${pct(share['有期徒刑'], 0)}`], 9.5, 4.85, 3.2, 1, 13);

s = content('測試集模型比較');
const keys = Object.keys(R);
s.addChart(pres.charts.BAR, [{ name: 'MAE（日）', labels: keys.map(k => k.split(' ')[0]), values: keys.map(k => Number(R[k].MAE_days)) }], {
  x: MX, y: 1.35, w: 6.1, h: 4.4, barDir: 'col', chartColors: keys.map(k => k.startsWith('M0') ? '9CA3AF' : /^M[12] /.test(k) ? HEX.accent2 : k.startsWith('M3') ? HEX.accent5 : k.startsWith('M5') ? HEX.accent6 : HEX.accent1),
  showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.0', dataLabelFontSize: 9, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' },
  catAxisLabelFontSize: 10, catAxisLabelColor: HEX.dk1, catAxisLabelFontFace: '+mn-lt', dataLabelFontFace: '+mn-lt', showLegend: false, showTitle: true, valAxisMinVal: 0, title: '刑度 MAE（日，越低越好）', titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: '+mn-lt' });
s.addChart(pres.charts.BAR, [{ name: '準確率', labels: keys.map(k => k.split(' ')[0]), values: keys.map(k => Number(R[k].ACC) * 100) }], {
  x: 6.8, y: 1.35, w: 5.9, h: 4.4, barDir: 'col', chartColors: keys.map(k => k.startsWith('M0') ? '9CA3AF' : /^M[12] /.test(k) ? HEX.accent2 : k.startsWith('M3') ? HEX.accent5 : k.startsWith('M5') ? HEX.accent6 : HEX.accent1),
  showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.0"%"', dataLabelFontSize: 9, valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' },
  catAxisLabelFontSize: 10, catAxisLabelColor: HEX.dk1, catAxisLabelFontFace: '+mn-lt', dataLabelFontFace: '+mn-lt', showLegend: false, showTitle: true, title: '刑種分類準確率（%，越高越好）', titleFontSize: 13, titleColor: HEX.dk2, titleFontFace: '+mn-lt', valAxisMinVal: 50 });
s.addText('灰＝baseline　藍＝線性模型（M1–M2）　綠＝LightGBM（M3）　金＝PyTorch ANN 集成（M4）　紫＝綜合集成（M5）', { x: MX, y: 5.9, w: 12, h: 0.4, fontSize: 12, color: HEX.accent3, isTextBox: true, margin: 0, fontFace: FONT });
const bestM = keys.filter(k => !k.startsWith('M0')).sort((a, b) => R[a].MAE_days - R[b].MAE_days)[0], bestA = keys.filter(k => !k.startsWith('M0')).sort((a, b) => R[b].ACC - R[a].ACC)[0];
const bestD = keys.filter(k => !k.startsWith('M0')).sort((a, b) => R[b].DAY_TOL - R[a].DAY_TOL)[0];
s.addText(`MAE 最低：${bestM.replace(/^M\d+ /, '')}（${n2(R[bestM].MAE_days)} 日）　刑種最準：${bestA.replace(/^M\d+ /, '')}（${pct(R[bestA].ACC)}）　日數（±10日或±50%）最準：${bestD.replace(/^M\d+ /, '')}（${pct(R[bestD].DAY_TOL)}）`, { x: MX, y: 6.3, w: 12.1, h: 0.45, fontSize: 14, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });

s = content('為什麼準確率只有六成多？');
const JC = M.judge_ceiling;
stat(s, MX, 1.45, 3.8, pct(R[bestA].ACC, 1), `目前最佳刑種準確率（${bestA.replace(/^M\d+ /, '')}）`, HEX.accent2);
stat(s, MX, 3.1, 3.8, pct(JC.ACC, 1), '若額外知道承辦法官（LightGBM）', HEX.accent4);
stat(s, MX, 4.75, 3.8, `${n1(JC.MAE_days)} 日`, `知道法官後的 MAE（原 ${n1(JC.base_MAE)} 日）`, HEX.accent1);
bullets(s, ['**換模型只能提升 1～2 個百分點**：線性、樹模型、ANN、集成都落在 65～67%', '**瓶頸在資料**：前科次數、實際經濟狀況、被害人意見等，判決多以「審酌一切情狀」帶過',
  '**刑種界線模糊**：拘役 50 日與徒刑 2 月實際差異不大（都可易科罰金）', `**法官風格**：光是知道承辦法官，準確率就提升 ${n1((JC.ACC - JC.base_ACC) * 100)} 個百分點`,
  '改進方向：取得更多量刑資訊（前科細節）、用語言模型讀懂量刑理由'], 4.8, 1.5, 7.9, 5.3, 15);
note(s, '老師可能會問為什麼準確率不高：重點是瓶頸在資料不在模型，用「知道法官」的上限實驗佐證。');

s = content('能猜中確切天數嗎？');
{
  const DA = DY.acc, M6r = DA['M6 天數分類模型'], SC = DY.same_case, TL = DY.tolerance, ex = SC.example;
  img(s, 'fig33_day_accuracy.png', MX, 1.3, 8.3, 3.4, '日數準確率');
  stat(s, 9.2, 1.35, 3.5, pct(TL['M5 綜合集成'].tol, 0), '±10 日或 ±50% 內（M5 綜合集成）', HEX.accent2);
  stat(s, 9.2, 2.95, 3.5, pct(M6r.test, 1), `M6 完全猜中天數（前三猜中 ${pct(M6r.top3, 0)}）`, HEX.accent1);
  stat(s, 9.2, 4.55, 3.5, `≈${pct(SC.top_share, 0)}`, '上限：相同條件案件猜最常見天數', HEX.accent4);
  bullets(s, [`**日數準確率**：預測天數四捨五入後比對（罰金 5,000 元＝拘役 5 日＝5 日）；迴歸模型完全相同只有約 3%`,
    `**M6 天數分類**：LightGBM ＋ ANN 直接猜 ${DY.n_common} 種常見天數中最可能的一個`,
    `**上限**：${ex.court} ${ex.n} 件條件完全相同的案件，判了 ${ex.days.length} 種天數，最常見的只占 ${pct(ex.days[0][1] / ex.n, 0)}；${SC.n_groups} 組平均最多猜中約 ${pct(SC.top_share, 0)}`], MX, 4.85, 8.3, 2.1, 12.5);
  note(s, `迴歸預測的是平均（例如 23.7 日），法官只判 20、30 日這類整數，所以完全猜中很難。M6 改猜「最可能判幾天」，完全猜中 ${pct(M6r.test)}，接近相同條件案件的上限約 ${pct(SC.top_share, 0)}。`);
}

s = content('ANN 集成在測試集上的預測');
img(s, 'fig23_test_error.png', MX, 1.35, 8.4, 3.6, '測試集誤差');
stat(s, 9.3, 1.4, 3.4, pct(ts.within15, 0), '預測誤差在 ±15 日內');
stat(s, 9.3, 3.0, 3.4, pct(annR.ACC, 0), '刑種分類準確率', HEX.accent2);
const ex6 = testEx.slice(0, 4);
table(s, ['法院', '金額', '累犯', '實際判決', '實際(日)', 'ANN預測(日)'], ex6.map(r => [r['法院'], r['竊取金額(元)'], r['累犯'], r['實際判決'], r['實際(日)'], r['ANN預測(日)']]), MX, 5.05, 12.1, [1.8, 1.6, 1, 3.3, 1.8, 2.6], 12);

s = content('實際判決 vs 模型預測');
{
  const AV = M.actual_vs_pred;
  img(s, 'fig34_actual_vs_pred.png', MX, 1.3, W - 2 * MX, 4.5, '實際判決與預測');
  bullets(s, [`**黑色虛線＝實際中位數**，彩色線＝模型預測中位數：走勢一致，但預測約低兩成（約 1 萬元：實際 ${n0(AV.test.actual['10000'])} 日、ANN 集成 ${n0(AV.test[D.ann]['10000'])} 日）；模型預測的是幾何平均，實際刑度右偏且集中在整數格點`,
    `**散點很分散**：同樣偷約 1 千元，實際刑度第 10～90 百分位為 ${n0(AV.test_spread.p10_1k)}～${n0(AV.test_spread.p90_1k)} 日；模型抓的是平均，散點寬度是法官之間本來的差異`,
    '線上預測器的金額圖可疊加實際判決散點（可關閉、可只看單一法院）'], MX, 5.85, 12.1, 1.2, 12.5);
}

s = content('線性迴歸 vs ANN：預測差異');
img(s, 'fig24_lin_vs_ann.png', MX, 1.3, 7.3, 5.6, '線性迴歸與 ANN');
table(s, ['', '線性迴歸', 'ANN'], [['MAE（日）', n2(C2.mae_lin), n2(C2.mae_ann)], ['刑種準確率', pct(C2.acc_lin), pct(C2.acc_ann)], ['參數量', n0(C2.params_lin), n0(C2.params_ann)], ['可解釋性', '高', '低']], 8.2, 1.4, 4.5, [1.6, 1.45, 1.45], 13);
bullets(s, [`MAE 差 ${n2(C2.mae_diff)} 日（95% CI ${n2(C2.mae_diff_ci[0])}～${n2(C2.mae_diff_ci[1])}）→ ${ciExcl0 ? '差異顯著' : '差異不顯著'}`, `兩者預測相關 r = ${n3(C2.r_pred)}，學到的規律幾乎一致`, '分歧集中在累犯、徒刑等較重案件', 'ANN 優勢：非線性、可吃文字；線性優勢：係數可解釋'], 8.2, 3.35, 4.5, 3.4, 13);

s = content('時間外推與置換特徵重要度');
const tsr = M.time_split;
stat(s, MX, 1.5, 3.6, `${n1(tsr.MAE_days)} 日`, '2019–2025 訓練 → 預測 2026 年的 MAE');
stat(s, MX, 3.15, 3.6, pct(tsr.ACC, 0), '2026 年刑種準確率', HEX.accent2);
bullets(s, ['量刑規律在年度之間大致穩定', '**重要度**：金額 ≫ 前科、和解、法院、累犯', '**經濟狀況、無業**幾乎無影響', 'ANN 與 LightGBM 排序一致'], MX, 4.85, 3.6, 2.0, 12.5);
img(s, 'fig13_feature_importance.png', 4.6, 1.35, 8.1, 5.5, '特徵重要度');

// ===== 各法院對比 =====
section('各法院對比', '偷同樣金額，各地院判得一樣嗎？');
s = content('同一金額區間內，各地院平均刑度');
img(s, 'fig14_same_amount_heatmap.png', MX, 1.3, 8.2, 5.6, '同金額熱圖');
const spr = Object.entries(E.same_amount_spread);
bullets(s, [`**${nSig}/${kwBins.length}** 個金額區間，各院差異達統計顯著（Kruskal-Wallis）`, ...spr.slice(1, 4).map(([b, v]) => `${b}：${v.min_court} ${n0(v.min)} 日 vs ${v.max_court} ${n0(v.max)} 日`)], 9.0, 1.5, 3.7, 5, 13);

s = content('同一個案件，換一個法院審理');
img(s, 'fig15_fixed_amount_by_court.png', MX, 1.3, 6.3, 5.6, '固定金額預測');
img(s, 'fig22_model_same_amount.png', 7.0, 1.6, 5.7, 3.4, 'ANN 標準被告');
bullets(s, [`迴歸「平均案件」偷 1 萬元：${fxNames[0]} ${n0(fixedPred[fxNames[0]]['10000'])} 日 → ${fxNames[fxNames.length - 1]} ${n0(fixedPred[fxNames[fxNames.length - 1]]['10000'])} 日`, 'ANN「標準被告」（初犯、坦承、未和解）模擬結果方向一致'], 7.0, 5.2, 5.7, 1.6, 13);

s = content('控制案件特徵後的法院效果');
img(s, 'fig05_court_effects.png', MX, 1.3, 8.6, 5.6, '法院效果');
stat(s, 9.4, 1.5, 3.3, `${sgn(D.strict.pct)}%`, `${D.strict.court_name}地院（最重）`, HEX.accent4);
stat(s, 9.4, 3.1, 3.3, `${sgn(D.lenient.pct)}%`, `${D.lenient.court_name}地院（最輕）`, HEX.accent2);
bullets(s, [`加入法院 R² ${n3(S.ols_r2_nocourt)} → ${n3(S.ols_r2_court)}，${pfmt(S.anova_court_p)}`, '未調整 vs 調整後排名不同：部分差異來自案件組成'], 9.4, 4.75, 3.3, 2, 12.5);

s = content('ANN 反事實模擬與法院 Embedding');
img(s, 'fig12_court_model_compare.png', MX, 1.3, 9.0, 5.0, '反事實與 Embedding');
stat(s, 9.9, 1.5, 2.8, n3(M.r_cf_fe), 'ANN 指數 vs 迴歸固定效果 相關係數', HEX.accent5);
bullets(s, [`同一批測試案件「送到」${L.cf.length} 個法院，只有法院不同`, '兩種方法排序一致 → 結論更可信'], 9.9, 3.2, 2.8, 3, 12.5);

s = content('全國與各區域趨勢');
img(s, 'fig06_national_trend.png', MX, 1.3, 12.1, 3.0, '全國趨勢');
img(s, 'fig07_region_trend.png', MX, 4.35, 8.0, 2.6, '區域趨勢');
bullets(s, [`區域差異顯著（${pfmt(S.kw_region[1])}）`, '調整後年度效果排除了案件組成改變的影響'], 8.8, 4.5, 3.9, 2.3, 13);

s = content('各地院的量刑文化與風格');
img(s, 'fig08_court_year_heatmap.png', MX, 1.3, 5.6, 5.6, '法院年度熱圖');
img(s, 'fig19_court_style.png', 6.4, 1.3, 6.3, 3.4, '量刑風格');
bullets(s, [`${S.court_year_stability.stable_neg.join('、')}每年偏輕；${S.court_year_stability.stable_pos.slice(0, 3).join('、')}等每年偏重`, `花蓮、桃園近年轉重`, '有些院偏好罰金（右下），有些偏好徒刑（左上）', '緩刑比例各院差異也大'], 6.4, 4.9, 6.3, 2.0, 14);

s = content('差異來自法院，還是法官？');
img(s, 'fig20_judge_vs_court.png', MX, 1.3, 7.6, 5.6, '法官差異');
const J = E.judge;
stat(s, 8.5, 1.5, 4.2, `${n3(J.r2_court)} → ${n3(J.r2_judge)}`, '殘差 R²：只用法院 → 改用法官');
bullets(s, [`承辦 ≥30 件的法官 ${n0(J.n_judges_30)} 位`, '同一法院內法官之間的差異也不小', '法院差異部分可能來自少數承辦法官的個人風格'], 8.5, 3.15, 4.2, 3.5, 13);

s = content('法官量刑偏離排行');
img(s, NAMED ? 'fig30_judge_rank_named.png' : 'fig30_judge_rank_anon.png', MX, 1.25, 6.4, 5.65, '法官排行');
const JR = E.judge_rank;
stat(s, 7.4, 1.45, 2.55, `${n0(JR.n_sig_pos)} 位`, '顯著偏重', HEX.accent4);
stat(s, 10.15, 1.45, 2.55, `${n0(JR.n_sig_neg)} 位`, '顯著偏輕', HEX.accent2);
bullets(s, [`承辦 ≥30 件法官 ${n0(JR.n_judges)} 位，偏離 ${sgn(JR.min_pct)}% ～ ${sgn(JR.max_pct)}%`, '經驗貝氏收縮：件數少的估計往平均拉近，避免誇大', NAMED ? '統計偏離≠量刑不當；分案方式等未觀察因素仍可能影響' : '法官以「法院-編號」匿名表示'], 7.4, 3.2, 5.3, 3.6, 13);
note(s, '這頁回答「是哪些法官」：用經驗貝氏收縮處理件數差異，並以可信區間判斷是否顯著。');

// ===== 延伸 =====
section('延伸分析', '量刑速查、情狀因素、竊取標的');
s = content('量刑速查：偷多少錢、是否累犯');
img(s, 'fig16_quick_table.png', MX, 1.3, 12.1, 5.0, '量刑速查');
const SM = E.small;
s.addText(`偷不到 100 元（${n0(SM.n)} 件）：非累犯判徒刑僅 ${pct(SM.prison_rate_nonrecid)}；累犯 ${pct(SM.prison_rate_recid)}`, { x: MX, y: 6.4, w: 12, h: 0.45, fontSize: 14, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });

s = content('哪些情狀讓刑度變重或變輕');
img(s, 'fig17_factor_effects.png', MX, 1.3, 7.4, 5.6, '情狀因素');
const fxs = Object.values(E.factor_effects).sort((a, b) => b.pct - a.pct);
bullets(s, [...fxs.slice(0, 3).map(f => `**${f.label}**：${sgn(f.pct)}%`), ...fxs.slice(-2).map(f => `**${f.label}**：${sgn(f.pct)}%`), '方向符合刑法第 57 條：素行、犯後態度、所生損害'], 8.3, 1.5, 4.4, 5, 13);

s = content('經濟狀況：偷同樣金額，刑度有差嗎？');
img(s, 'fig31_econ.png', MX, 1.35, 8.7, 3.25, '經濟狀況與刑度');
const EE = E.econ.effects, ED = E.econ.desc;
table(s, ['經濟狀況', '平均刑度', '累犯比例', '調整後差異'], ['貧困', '勉持', '小康以上'].map(k => [k, n1(ED[k].days) + ' 日', pct(ED[k].recid, 0), k === '小康以上' ? '基準' : `${sgn(EE[k].pct, 1)}%`]), MX, 4.8, 6.2, [1.4, 1.6, 1.6, 1.6], 13);
bullets(s, ['**未調整**：小康以上的被告平均刑度最低', '**控制前科、累犯等因素後**：差異幾乎消失', `經濟 × 金額交互作用 ${pfmt(E.econ.interaction_p)}`, '表面差距來自「經濟較差者前科較多」，不是法官依經濟狀況調整'], 7.1, 4.75, 5.6, 2.2, 13);
note(s, '經濟狀況是使用者要求加入的分析：結論是控制其他因素後幾乎沒有影響，置換重要度也一致。');

const PB = E.probation, PO = PB.outcomes;
s = content('緩刑 vs 易科罰金：判有期徒刑反而划算？');
img(s, 'fig32_probation.png', MX, 1.3, 12.1, 4.3, '緩刑與易科罰金');
bullets(s, [`**緩刑看人不看刑種**：無前科＋已和解 ${pct(PB.rate_by_profile['無前科＋已和解'], 0)} 緩刑，累犯 ${pct(PB.rate_by_profile['累犯'], 1)}`,
  `**控制其他因素後，有期徒刑緩刑勝算只有拘役的 ${n2(PB.or_pen_vs_detention['有期徒刑'])} 倍**`, `有期徒刑＋緩刑僅 ${n0(PO['有期徒刑＋緩刑'].n)} 件：金額較高、無前科、已和解；替代結果是易科約 ${n0(PO['有期徒刑'].cost / 10000)} 萬元`,
  '緩刑非免費：保護管束、法治教育、公庫支付；再犯撤銷就要執行'], MX, 5.75, 12.1, 1.2, 13);
note(s, '回應「有期徒刑＋緩刑不用付錢，好像比拘役易科罰金划算」的疑問：拿到緩刑取決於被告是否初犯與和解，不是刑種。');

s = content('線上量刑預測器：5 種模型即時比較');
img(s, 'web_screenshot.png', MX, 1.3, 7.4, 5.55, '量刑預測器網頁截圖');
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 8.35, y: 1.3, w: 4.35, h: 5.55, fill: { color: HEX.lt2 }, line: { color: 'DDE2EA', width: 0.75 }, rectRadius: 0.08 });
s.addImage({ path: path.join(FIG, 'qr_web.png'), x: 9.33, y: 1.5, w: 2.4, h: 2.4, altText: '量刑預測器網址 QR code', objectName: 'qr-web', hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' } });
s.addText('手機掃描，立即試用', { x: 8.5, y: 3.95, w: 4.05, h: 0.35, fontSize: 13, color: HEX.accent3, align: 'center', isTextBox: true, margin: 0, fontFace: FONT });
s.addText([{ text: WEB_URL, options: { hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' } } }], { x: 8.5, y: 4.3, w: 4.05, h: 0.4, fontSize: 14, bold: true, color: HEX.accent2, align: 'center', isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, ['金額滑桿、標的、法院、經濟、16 項情狀', '5 種模型＋平均刑度 95% 信賴區間、最可能天數', '同案件換 19 所法院的預測', '全部在瀏覽器內計算'], 8.6, 4.85, 3.95, 1.9, 13);
note(s, '現場可以請台下掃 QR code，或直接示範：把金額從 1 千拉到 1 萬、勾選累犯、切換法院，看兩個模型的預測怎麼變。');

// ===== 結論 =====
section('結論', '');
s = content('結論');
card(s, MX, 1.35, 5.95, 2.5, '1. 金額與刑度', `金額加倍刑度約 +${n0(S.amount_double_effect_pct)}%；前科、累犯加重最多，和解可減輕；經濟狀況控制其他因素後幾乎無影響`, null, 16);
card(s, 6.75, 1.35, 5.95, 2.5, '2. 趨勢', `判決量逐年增加；控制案件特徵後刑度略為趨輕（2025 年約 ${sgn(S.year_table['2025'].adj_pct)}%）；${S.court_year_stability.n_stable}/${S.court_year_stability.n_courts} 院輕重方向逐年一致`, null, 16);
card(s, MX, 4.05, 5.95, 2.6, '3. 偷同樣金額，各地院不一樣', `${nSig}/${kwBins.length} 金額區間差異顯著；控制案件因素後仍顯著；${D.strict.court_name}較重、${D.lenient.court_name}較輕；法官差異更大`, null, 16);
card(s, 6.75, 4.05, 5.95, 2.6, '4. 5 種模型預測', `MAE 最低 ${Object.keys(R).filter(k => !k.startsWith('M0')).sort((a, b) => R[a].MAE_days - R[b].MAE_days)[0].replace(/^M\d+ /, '')}；ANN 集成比線性迴歸少 ${n2(C2.mae_diff)} 日（${ciExcl0 ? '顯著' : '不顯著'}）；準確率瓶頸在資料，知道法官可達 ${pct(M.judge_ceiling.ACC, 0)}`, null, 16);

s = content('研究限制與未來方向');
s.addText('研究限制', { x: MX, y: 1.4, w: 5.9, h: 0.4, fontSize: 17, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, ['規則式文字抽取仍有誤差', '只納入單一罪、有記載金額的案件（約三分之一）', '判決未記載的因素（前科次數、經濟狀況）無法控制', '刑度換算為「日」是簡化假設', '相關不等於因果'], MX, 1.9, 5.9, 4.5, 14);
s.addText('未來方向', { x: 6.9, y: 1.4, w: 5.8, h: 0.4, fontSize: 17, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, ['用中文 BERT 取代字元 bigram', '納入數罪併罰案件（以每一罪為單位）', '擴展到加重竊盜、詐欺等罪名', '結合司法院量刑資訊系統做前後比較'], 6.9, 1.9, 5.8, 4.5, 14);

s = pres.addSlide({ masterName: 'SECTION', sectionTitle: secName });
s.addText('謝謝聆聽', { placeholder: 'title' }); s.addText('Q & A', { placeholder: 'body' });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 10.15, y: 4.55, w: 2.45, h: 2.45, fill: { color: 'FFFFFF' }, line: { color: 'FFFFFF' }, rectRadius: 0.08 });
s.addImage({ path: path.join(FIG, 'qr_web.png'), x: 10.27, y: 4.67, w: 2.21, h: 2.21, altText: '量刑預測器網址 QR code', objectName: 'qr-end', hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' } });
s.addText([{ text: '線上量刑預測器　', options: { color: 'FFFFFF' } }, { text: WEB_URL, options: { hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' }, color: HEX.accent1 } }],
  { x: 0.9, y: 6.45, w: 9.0, h: 0.45, fontSize: 14, isTextBox: true, margin: 0, fontFace: FONT });

const out = path.join(L.OUT, `期末報告簡報_竊盜量刑分析_${VER}.pptx`);
pres.writeFile({ fileName: out }).then(async () => { await applyTheme(out, THEME); console.log('wrote', out); });
