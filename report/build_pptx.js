// build_pptx.js — 期末報告簡報（給國中生也聽得懂的版本：每個技術概念先用白話說明，再列出技術細節）
const fs = require('fs');
const path = require('path');
const pptxgen = require('pptxgenjs');
const sizeOf = require('image-size');
const L = require('./lib');
const { S, E, M, D, DY, funnel, testEx, n0, n1, n2, n3, pct, sgn, pfmt, FIG } = L;
const PRE = JSON.parse(fs.readFileSync(path.join(L.OUT, 'preprocess.json'), 'utf8'));
const qa = JSON.parse(fs.readFileSync(path.join(L.OUT, 'manual_check.json'), 'utf8'));
const VAL = JSON.parse(fs.readFileSync(path.join(L.OUT, 'system_validation.json'), 'utf8'));
const { applyTheme } = require('/root/.claude/skills/synced/ffb31e31-ded7-4821-b5b5-b0fd2d82105c_3218ada9-c005-4c98-be1a-ebf7a84ae7a0/pptx/scripts/apply_theme.js');

const TITLE = '臺灣各地方法院普通竊盜罪竊取金額與量刑差異之分析及人工神經網路預測';
const NAMED = process.env.NAMED === '1';
const VER = NAMED ? '實名版' : '匿名版';
const FONT = 'Microsoft JhengHei';
const MONO = 'Courier New';
const THEME = { name: 'Judgment', headFontFace: FONT, bodyFontFace: FONT,
  colors: { dk1: '1B1F2A', lt1: 'FFFFFF', dk2: '1E2A44', lt2: 'F3F5F9', accent1: 'C8962E', accent2: '2E5C8A', accent3: '7A8CA5',
    accent4: 'C0504D', accent5: '3C8D6E', accent6: '8E6BB8', hlink: '2E5C8A', folHlink: '7A8CA5' } };
const HEX = THEME.colors;
const LINE = 'DDE2EA';

const WEB_URL = 'https://alenhu2005.github.io/my-repo/';
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
pres.title = TITLE; pres.author = '期末專題';
const C = pres.SchemeColor;
const W = 13.333, MX = 0.6, CW = W - 2 * MX;

// ---------- 版面 (layouts) ----------
pres.defineSlideMaster({ title: 'TITLE', background: { color: HEX.dk2 }, objects: [
  { placeholder: { options: { name: 'title', type: 'title', x: 0.9, y: 1.8, w: 11.5, h: 2.2, fontSize: 34, bold: true, color: C.background1, valign: 'top', fontFace: FONT }, text: '' } },
  { placeholder: { options: { name: 'body', type: 'body', x: 0.9, y: 4.3, w: 11.5, h: 1.6, fontSize: 16, color: C.accent3, valign: 'top', fontFace: FONT }, text: '' } },
] });
pres.defineSlideMaster({ title: 'SECTION', background: { color: HEX.dk2 }, objects: [
  { placeholder: { options: { name: 'title', type: 'title', x: 0.9, y: 2.7, w: 11.5, h: 1.2, fontSize: 40, bold: true, color: C.background1, fontFace: FONT }, text: '' } },
  { placeholder: { options: { name: 'body', type: 'body', x: 0.9, y: 4.0, w: 11.5, h: 1.6, fontSize: 18, color: C.accent1, valign: 'top', fontFace: FONT }, text: '' } },
] });
pres.defineSlideMaster({ title: 'CONTENT', background: { color: HEX.lt1 }, margin: [0.5, 0.6, 0.5, 0.6],
  slideNumber: { x: 12.35, y: 7.0, w: 0.6, h: 0.3, fontSize: 10, color: HEX.accent3, fontFace: FONT },
  objects: [
    { placeholder: { options: { name: 'title', type: 'title', x: MX, y: 0.35, w: CW, h: 0.8, fontSize: 28, bold: true, color: C.text2, valign: 'middle', align: 'left', fontFace: FONT }, text: '' } },
    { text: { text: '竊盜量刑分析｜期末專題', options: { x: MX, y: 7.0, w: 6, h: 0.3, fontSize: 10, color: HEX.accent3, fontFace: FONT } } },
  ] });

let secName = '';
let pendingCode = null;   // 上一張概念頁對應、待插入的程式碼頁
function flushCode() { const q = pendingCode; pendingCode = null; if (q) q.forEach(a => codeSlide(...a)); }
function section(title, sub) {
  flushCode();
  secName = title; pres.addSection({ title });
  const s = pres.addSlide({ masterName: 'SECTION', sectionTitle: secName });
  s.addText(title, { placeholder: 'title' }); if (sub) s.addText(sub, { placeholder: 'body' });
  return s;
}
function rawContent(title) {
  const s = pres.addSlide({ masterName: 'CONTENT', sectionTitle: secName });
  s.addText(title, { placeholder: 'title' });
  return s;
}
function content(title) {
  flushCode();
  const s = rawContent(title);
  if (CODE[title]) { pendingCode = CODE[title]; usedCode.add(title); }
  return s;
}
// ---------- 程式碼頁：左邊是真實程式碼截圖（report/code_shots.py 產生），右邊逐行說明 ----------
const CS = JSON.parse(fs.readFileSync(path.join(L.OUT, 'code_shots.json'), 'utf8'));
const CIRC = '①②③④⑤⑥⑦';
function codeSlide(title, key, items, lead) {
  const m = CS[key];
  if (!m) throw new Error('沒有程式碼截圖：' + key);
  if (items.length !== m.marks.length) throw new Error(`${key}：說明 ${items.length} 條，但截圖標了 ${m.marks.length} 行`);
  const s = rawContent(title), file = `code_${key}.png`;
  const d = sizeOf(fs.readFileSync(path.join(FIG, file))), ratio = d.height / d.width;
  const rich = (items_) => items_.map(([i, t], k) => [
    { text: `${CIRC[i]} 第 ${m.marks[i]} 行`, options: { bold: true, color: HEX.accent1, breakLine: true, paraSpaceAfter: 2 } },
    { text: t, options: { color: HEX.dk1, breakLine: k < items_.length - 1, paraSpaceAfter: 10 } }]).flat();
  const idx = items.map((t, i) => [i, t]);
  const wideH = CW * ratio;
  if (wideH <= 3.6) {
    // 寬而短的程式碼：整頁寬度放在上方，說明分兩欄放在下方
    s.addImage({ path: path.join(FIG, file), x: MX, y: 1.3, w: CW, h: wideH, altText: `程式碼截圖：${m.title}`, objectName: file });
    let y = 1.3 + wideH + 0.25;
    if (lead) { para(s, `**${lead}**`, MX, y, CW, 0.4, 15); y += 0.5; }
    const half = Math.ceil(idx.length / 2), cw = (CW - 0.4) / 2;
    [idx.slice(0, half), idx.slice(half)].forEach((col, c) => {
      if (col.length) s.addText(rich(col), { x: MX + c * (cw + 0.4), y, w: cw, h: 6.85 - y, fontSize: 14, valign: 'top', fontFace: FONT, isTextBox: true, margin: 0 });
    });
  } else {
    // 較長的程式碼：放左邊，說明放右邊
    let bw = 8.1, bh = bw * ratio; if (bh > 5.5) { bh = 5.5; bw = bh / ratio; }
    s.addImage({ path: path.join(FIG, file), x: MX, y: 1.3, w: bw, h: bh, altText: `程式碼截圖：${m.title}`, objectName: file });
    const box = { x: MX, w: bw };
    const x = box.x + box.w + 0.35, w = W - MX - x; let y = 1.3;
    if (lead) {
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h: 0.95, fill: { color: HEX.lt2 }, line: { color: HEX.lt2 }, rectRadius: 0.08, objectName: 'code-lead' });
      para(s, lead, x + 0.18, y + 0.12, w - 0.36, 0.75, 14); y += 1.15;
    }
    s.addText(rich(idx), { x, y, w, h: 6.85 - y, fontSize: 14, valign: 'top', fontFace: FONT, isTextBox: true, margin: 0 });
  }
  note(s, `程式碼截圖取自 ${m.file} 第 ${m.first}–${m.last} 行。依編號說明每一個重點行。`);
}
const usedCode = new Set();
// 概念頁標題 → 緊接其後的程式碼頁：[頁標題, 截圖代號, 逐行說明, 開頭一句（可省略）]
const CODE = {
  '網路爬蟲：讓程式代替我們點網頁': [['程式碼：送出查詢', 'scrape', [
    '先取得表單的隱藏通行碼（__VIEWSTATE 等），沒有它伺服器不接受查詢',
    '查詢條件：案由「竊盜」、主文「犯竊盜罪」；離島法院主文沒有索引，留空改用案由',
    '用 POST 送出整份表單，最多等 40 秒；失敗會自動重試，最多 5 次',
    '用正規表示式從回應中抓出查詢結果代碼 q，之後用它翻頁',
    '讀出「共 N 筆」；只有一頁時網頁不顯示，改數連結數量（第 73 行）']]],
  '正規表示式：文字的「搜尋規則」': [['程式碼：從主文抓出刑度', 'regex', [
    '「處有期徒刑 X 年 Y 月」：兩個括號分別抓年、月；%s 會換成數字規則，國字或阿拉伯數字都能比對',
    '「處拘役 X 日」：抓出天數',
    '「處罰金 X 元」：「新臺幣」可有可無',
    '三種刑度只取第一個符合的，交給 cn2num() 轉成數字',
    '「以新臺幣 X 元折算壹日」：記下易科罰金或易服勞役的標準']]],
  '國字數字轉換：cn2num()': [
    ['程式碼：cn2num() 主程式', 'cn2num', [
      '全形數字轉半形，「万」統一成「萬」',
      '有「億」就切開：億前面那段交給 _small() 計算，再乘 1 億',
      '同樣用「萬」切開，萬前面那段乘 1 萬',
      '最後加上萬以下的部分，回傳結果'], '把「1萬2,000」「壹萬貳仟」這類寫法轉成數字'],
    ['程式碼：_small() 處理萬以下的部分', 'cn2num_small', [
      '整段都是阿拉伯數字（例如 2,000）就直接轉換',
      '遇到國字數字（壹、貳……）先記下來',
      '遇到單位（十、百、千）：剛記下的數字乘上單位加進總和；「十五」前面沒有數字就當 1',
      '最後剩下的個位數也加進去'], '例：「貳仟伍佰」= 2 × 1000 + 5 × 100 = 2,500']],
  '最難的一步：抽出「竊取金額」': [
    ['程式碼：找出所有候選金額', 'amount', [
      '先刪掉判決最後附錄的法條，避免「50 萬元以下罰金」被當成金額',
      '找「價值／合計／現金」等關鍵字後面 14 字內的「X 元」',
      '金額前 12 個字出現罰金、賠償、和解等字就跳過',
      '屬於「合計、總計」的放進總額清單',
      '其他的放進各項清單']],
    ['程式碼：三層優先順序', 'amount2', [
      '有總額：取總額與「各項去重加總」中較大的',
      '沒有總額：相同數字只算一次（set），再加總',
      '兩者都沒有：改用主文的「犯罪所得 X 元」'], '總額 → 各項加總 → 主文沒收金額']],
  '情狀旗標：16 個「是／否」欄位': [['程式碼：判斷累犯（否定語境規則）', 'recid', [
    '主文寫到「累犯」，一定是累犯',
    '全文出現「構成累犯、論以累犯」等肯定說法',
    '否定說法：「不構成累犯」「累犯……云云」「未主張累犯」等',
    '主文有累犯，或「有肯定說法而且沒有否定說法」，才算累犯'], '避免把「不構成累犯」誤判成累犯']],
  '案件細節：再多 12 個「是／否」欄位': [['程式碼：案件細節與防止偷看答案', 'detail', [
    'SENT_WORDS：會透露判決結果的字眼（易科、易服、處拘役、第 41／42 條……）',
    '接續犯：同一個機會連續多次下手',
    '撿拾回收物：回收、資源、廢棄、撿拾',
    '只保留不含這些字眼的句子，再從中找案件細節']]],
  '排除條件：清洗漏斗': [['程式碼：一步一步排除', 'funnel', [
    'step() 是共用函式：給它名稱與條件，就留下符合的資料',
    'df[mask] 只保留條件為 True 的列，並記下刪了幾筆（漏斗圖的數字）',
    '~ 代表「不是」：排除加重竊盜',
    '只留單一被告、單一罪',
    '排除適用舊法的判決']]],
  '缺失值與極端值': [['程式碼：刑度換算、極端值與 log', 'convert', [
    '易服勞役標準：判決寫 1,000～3,000 元就用它，否則用 1,000 元',
    '換算成日：徒刑 × 30、拘役直接用、罰金 ÷ 折算標準',
    '金額最高的 0.5% 當成極端值刪除',
    '金額取 log₁₀',
    '刑度取 log(1 + 日數)']]],
  'One-hot 編碼與 Embedding：把「類別」變成數字': [['程式碼：組合特徵矩陣', 'features', [
    '先算 log 金額的平均與標準差',
    'z = (x − 平均) ÷ 標準差，金額平方項也用 z 計算',
    'one-hot：(df.econ == e) 讓每一種經濟狀況成為一欄 0/1',
    '法院 one-hot：用單位矩陣 np.eye，依法院編號取出對應的列']]],
  '切分資料：練習題、模擬考、正式考試': [['程式碼：切分與標準化', 'split', [
    '用固定種子 42 把全部案件隨機排列',
    '前 70% 訓練集、接著 15% 驗證集、最後 15% 測試集',
    '平均與標準差只用訓練集 X[tr] 計算',
    '再用同一組數字標準化全部資料，避免資料洩漏']]],
  'M1 線性迴歸：找一條最接近資料的線': [['程式碼：NumPy 手寫線性迴歸與 softmax', 'linear', [
    '正規方程式 (AᵀA + λI)β = Aᵀy；用 solve 解方程組，比直接求反矩陣穩定',
    'softmax：把三個分數變成加起來等於 1 的機率（先減最大值避免溢位）',
    '梯度下降：依「預測機率 − 正確答案」修正權重，再加 L2 懲罰',
    '只用訓練集 A[tr] 求出刑度係數與刑種權重']]],
  'M2 交互作用迴歸與 Ridge 正則化': [['程式碼：交互作用與 λ 選擇', 'inter', [
    '列出所有兩兩配對，例如（金額, 累犯）',
    '每一對相乘，成為新的「交互作用」特徵',
    'Ridge 的 λ 試 1、10、100、1000 四種',
    '留下驗證集 MAE 最小的 λ']]],
  'M3 LightGBM：一連串的是非題': [['程式碼：LightGBM 隨機搜尋', 'lgb', [
    '超參數候選值：葉節點數、學習率、每葉最少樣本……',
    '驗證誤差 100 輪沒改善就停，決定要種幾棵樹',
    '隨機搜尋 16 次',
    '每次從每個超參數的候選值中隨機挑一個',
    '依驗證集 MAE 排序，取最好的一組']]],
  '把神經元疊成網路：ANN 架構': [['程式碼：PyTorch 網路定義', 'ann', [
    '法院 Embedding：每個法院對應一組可學習的向量',
    '每一層：Linear → BatchNorm → ReLU → Dropout',
    '兩個輸出頭：刑度（1 個數字）、刑種（3 個分數）',
    '案件特徵與法院向量串接（cat）後送進共用主幹']]],
  'ANN 怎麼學習？損失函數與梯度下降': [['程式碼：一個 epoch 的訓練', 'train', [
    '訓練時每個 epoch 打亂案件順序',
    '損失 = 刑度的 MSE + λ × 刑種的交叉熵',
    '三步驟：清空梯度 → 反向傳播算梯度 → 更新權重',
    '驗證分數固定 λ = 0.5，不同設定才能公平比較']]],
  '避免「死背」：防止過度擬合': [['程式碼：訓練迴圈與 early stopping', 'fit', [
    '固定亂數種子，結果可以重現',
    'AdamW 優化器：學習率與 weight decay 來自超參數',
    '驗證誤差 3 個 epoch 沒進步，學習率減半',
    '驗證誤差創新低就存檔，只保留最好的一版',
    '連續 patience 次沒進步就提前停止']]],
  '超參數搜尋：模型的設定怎麼挑？': [['程式碼：ANN 隨機搜尋', 'search', [
    '7 個超參數的候選值',
    '隨機抽 24 組設定',
    '搜尋時最多 60 個 epoch、6 次沒進步就停，節省時間',
    '依驗證集 loss 排序，第一名就是最佳設定']]],
  '集成：多問幾個人，再取平均': [['程式碼：M4 與 M5 集成', 'ensemble', [
    '同一組最佳設定，用 5 個亂數種子各訓練一次',
    '5 個網路的預測取平均 → M4 ANN 集成',
    'M1～M4 依驗證集 MAE 排序，取前 3 名',
    '前 3 名的預測再平均 → M5 綜合集成']]],
  '猜「平均」和猜「最可能」不一樣': [['程式碼：M6 天數分類', 'day', [
    '訓練集中出現 30 次以上的刑度當作類別',
    '每件案件對應到最接近的類別（在 log 尺度比距離）',
    '準確率：機率最高的天數與實際天數相同才算對',
    'LightGBM 與 ANN 的機率各占一半']]],
  '差 0.45 日是真的嗎？Bootstrap 與信賴區間': [['程式碼：Bootstrap 與 Wilcoxon 檢定', 'boot', [
    '每件測試案件，兩個模型各錯幾天',
    '有放回地重抽 5,445 件、算平均差距，重複 2,000 次',
    'Wilcoxon 檢定：逐案比較兩個模型的誤差',
    '2,000 個結果的第 2.5% 與 97.5% → 95% 信賴區間']]],
  '置換重要度：哪個條件最影響預測？': [['程式碼：置換重要度', 'perm', [
    '每個特徵重複打亂 3 次取平均，結果更穩定',
    '產生一組隨機的排列順序',
    '只把這一欄換成打亂後的值，其他欄不動',
    '打亂後的誤差 − 原本的誤差 = 重要度']]],
  '第二步：控制案件條件後，再比較法院': [['程式碼：法院固定效果迴歸', 'ols', [
    '基準模型：只用案件條件（ctrl：金額、累犯、和解……）與年度',
    '加入 C(court)：每個法院有自己的截距，也就是「法院加減分」；HC1 為穩健標準誤',
    'F 檢定（ANOVA）：加入法院後，解釋力是否顯著提升'], '比較「有法院」與「沒有法院」兩個模型']],
  '法官量刑偏離排行': [['程式碼：經驗貝氏收縮', 'eb', [
    'σ²：同一位法官的案件之間差多少',
    'τ²：法官之間真正的差異（扣掉抽樣誤差）',
    '收縮比例 = τ² ÷ (τ² + σ²/n)：案件數 n 越少，比例越小',
    '法官的偏離 × 收縮比例 = 收縮後的估計'], '案件少的法官，估計值往平均拉近']],
  '網頁怎麼運作？': [['程式碼：瀏覽器裡的模型（JavaScript）', 'web', [
    'ANN：案件特徵接上法院向量',
    '每層 Linear → BatchNorm → ReLU，和 PyTorch 的計算完全相同',
    '走訪一棵決策樹：和門檻比較，往左或往右，直到葉節點',
    'LightGBM 刑種：第 i 棵樹屬於第 i % 3 類，加總後再 softmax']]],
};
function img(s, file, x, y, maxW, maxH, alt) {
  const fp = path.join(FIG, file); const d = sizeOf(fs.readFileSync(fp));
  let w = maxW, h = w * d.height / d.width;
  if (h > maxH) { h = maxH; w = h * d.width / d.height; }
  const ox = x + (maxW - w) / 2;
  s.addImage({ path: fp, x: ox, y, w, h, altText: alt || file, objectName: file });
  return { x: ox, y, w, h };
}
// **粗體** 標記 → 文字片段
function runs(t, base = {}) {
  return String(t).split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map(p => ({ text: p.replace(/\*\*/g, ''), options: { ...base, bold: p.startsWith('**'), color: p.startsWith('**') ? HEX.dk2 : HEX.dk1 } }));
}
function bullets(s, items, x, y, w, h, fs = 15) {
  s.addText(items.map((t, i) => {
    const parts = runs(t);
    return parts.map((p, j) => {   // 項目符號只放在每項第一段文字（之後的段落會開新項目）；多餘的段落屬性由 fixParagraphs() 清除
      const o = { ...p.options }; if (j === 0) { o.bullet = { indent: 16 }; o.paraSpaceAfter = 8; }
      if (j === parts.length - 1 && i < items.length - 1) o.breakLine = true;
      return { text: p.text, options: o };
    });
  }).flat(), { x, y, w, h, fontSize: fs, valign: 'top', fontFace: FONT, isTextBox: true, margin: 4 });
}
// 段落文字（\n 分段，支援 **粗體**）
function para(s, text, x, y, w, h, fs = 15, opts = {}) {
  const ps = String(text).split('\n');
  s.addText(ps.map((p, i) => { const r = p ? runs(p) : [{ text: ' ', options: {} }]; r[0].options.paraSpaceAfter = 6; if (i < ps.length - 1) r[r.length - 1].options.breakLine = true; return r; }).flat(),
    { x, y, w, h, fontSize: fs, valign: 'top', fontFace: FONT, isTextBox: true, margin: 0, ...opts });
}
function head(s, text, x, y, w, color = HEX.dk2, fs = 17) {
  s.addText(text, { x, y, w, h: 0.42, fontSize: fs, bold: true, color, isTextBox: true, margin: 0, fontFace: FONT, valign: 'middle' });
}
function tag(s, text, x, y, color, w = 1.35) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h: 0.36, fill: { color }, line: { color }, rectRadius: 0.18, objectName: 'tag' });
  s.addText(text, { x, y, w, h: 0.36, fontSize: 12, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', isTextBox: true, margin: 0, fontFace: FONT });
}
// 白話說明卡（淺底）＋技術細節卡（白底）
function plainBox(s, x, y, w, h, text, fs = 15) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: HEX.lt2 }, line: { color: HEX.lt2 }, rectRadius: 0.08, objectName: 'plain-card' });
  tag(s, '白話說明', x + 0.25, y + 0.22, HEX.accent1);
  para(s, text, x + 0.25, y + 0.75, w - 0.5, h - 0.9, fs);
}
function techBox(s, x, y, w, h, items, fs = 14) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: 'FFFFFF' }, line: { color: LINE, width: 1 }, rectRadius: 0.08, objectName: 'tech-card' });
  tag(s, '技術細節', x + 0.25, y + 0.22, HEX.dk2);
  bullets(s, items, x + 0.15, y + 0.72, w - 0.3, h - 0.85, fs);
}
function stat(s, x, y, w, big, label, color = HEX.accent1, h = 1.45) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: HEX.lt2 }, line: { color: HEX.lt2 }, rectRadius: 0.08, objectName: 'stat-bg' });
  s.addText(big, { x: x + 0.2, y: y + 0.12, w: w - 0.4, h: 0.75, fontSize: 30, bold: true, color, fontFace: FONT, isTextBox: true, margin: 0, valign: 'middle' });
  s.addText(label, { x: x + 0.2, y: y + 0.88, w: w - 0.4, h: h - 0.95, fontSize: 13, color: HEX.dk1, fontFace: FONT, isTextBox: true, margin: 0, valign: 'top' });
}
function card(s, x, y, w, h, title, text, num, tfs = 14) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: HEX.lt2 }, line: { color: LINE, width: 0.75 }, rectRadius: 0.08, objectName: 'card' });
  if (num) {
    s.addShape(pres.shapes.OVAL, { x: x + 0.2, y: y + 0.22, w: 0.5, h: 0.5, fill: { color: HEX.accent1 }, line: { color: HEX.accent1 } });
    s.addText(String(num), { x: x + 0.2, y: y + 0.22, w: 0.5, h: 0.5, fontSize: 16, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', isTextBox: true, margin: 0, fontFace: FONT });
  }
  const tx = num ? x + 0.85 : x + 0.25;
  s.addText(title, { x: tx, y: y + 0.18, w: x + w - tx - 0.2, h: 0.55, fontSize: 16, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, valign: 'middle', fontFace: FONT });
  para(s, text, x + 0.25, y + 0.85, w - 0.5, h - 1.0, tfs);
}
function table(s, headRow, rows, x, y, w, colW, fs = 14, rowH = 0.38) {
  const hdr = headRow.map(t => ({ text: String(t), options: { bold: true, color: 'FFFFFF', fill: { color: HEX.dk2 }, align: 'center', valign: 'middle' } }));
  const body = rows.map((r, ri) => r.map((t, ci) => ({ text: String(t), options: { color: HEX.dk1, fill: { color: ri % 2 ? HEX.lt2 : 'FFFFFF' }, align: ci === 0 || String(t).length > 12 || headRow.includes('意思') ? 'left' : 'center', valign: 'middle' } })));   // 長句靠左、短的數值置中
  s.addTable([hdr, ...body], { x, y, w, colW, fontSize: fs, fontFace: FONT, border: { type: 'solid', pt: 0.5, color: 'D0D6E0' }, margin: 0.06, rowH });
}
// 流程：編號方塊＋箭頭
function flow(s, steps, x, y, w, h, fs = 13) {
  const n = steps.length, gap = 0.32, bw = (w - gap * (n - 1)) / n;
  steps.forEach(([t, d], i) => {
    const bx = x + i * (bw + gap);
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: bx, y, w: bw, h, fill: { color: HEX.lt2 }, line: { color: LINE, width: 0.75 }, rectRadius: 0.08, objectName: 'flow-step' });
    s.addShape(pres.shapes.OVAL, { x: bx + 0.15, y: y + 0.15, w: 0.42, h: 0.42, fill: { color: HEX.accent1 }, line: { color: HEX.accent1 } });
    s.addText(String(i + 1), { x: bx + 0.15, y: y + 0.15, w: 0.42, h: 0.42, fontSize: 14, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', isTextBox: true, margin: 0, fontFace: FONT });
    s.addText(t, { x: bx + 0.65, y: y + 0.12, w: bw - 0.75, h: 0.5, fontSize: 15, bold: true, color: HEX.dk2, isTextBox: true, margin: 0, valign: 'middle', fontFace: FONT });
    para(s, d, bx + 0.18, y + 0.72, bw - 0.33, h - 0.82, fs);
    if (i < n - 1) s.addShape(pres.shapes.RIGHT_ARROW, { x: bx + bw + 0.05, y: y + h / 2 - 0.13, w: gap - 0.1, h: 0.26, fill: { color: HEX.accent3 }, line: { color: HEX.accent3 } });
  });
}
function code(s, text, x, y, w, h, fs = 13) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: '1E2A44' }, line: { color: '1E2A44' }, rectRadius: 0.06, objectName: 'code-bg' });
  s.addText(text, { x: x + 0.2, y: y + 0.12, w: w - 0.4, h: h - 0.24, fontSize: fs, fontFace: MONO, color: 'E8EDF5', isTextBox: true, margin: 0, valign: 'top' });
}
function circ(s, x, y, d, fill, text, fs = 13, color = 'FFFFFF') {
  s.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill } });
  if (text != null) s.addText(text, { x, y, w: d, h: d, fontSize: fs, bold: true, color, align: 'center', valign: 'middle', isTextBox: true, margin: 0, fontFace: FONT });
}
function line(s, x1, y1, x2, y2, color = HEX.accent3, width = 1.5) {
  s.addShape(pres.shapes.LINE, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1) || 0.001, h: Math.abs(y2 - y1) || 0.001,
    flipV: (y2 < y1) !== (x2 < x1), line: { color, width } });
}
function box(s, x, y, w, h, text, fill = HEX.lt2, fs = 13, color = HEX.dk1, bold = false) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: fill }, line: { color: fill === 'FFFFFF' ? LINE : fill }, rectRadius: 0.06 });
  s.addText(text, { x, y, w, h, fontSize: fs, color, bold, align: 'center', valign: 'middle', isTextBox: true, margin: 0.04, fontFace: FONT });
}
const note = (s, t) => s.addNotes(t);
const short = (k) => k.replace(/^M\d+ /, '');
const CHART = { catAxisLabelColor: HEX.dk1, valAxisLabelColor: HEX.dk1, catAxisLabelFontFace: '+mn-lt', valAxisLabelFontFace: '+mn-lt', dataLabelFontFace: '+mn-lt',
  titleFontFace: '+mn-lt', legendFontFace: '+mn-lt', catAxisLabelFontSize: 12, valAxisLabelFontSize: 11, dataLabelFontSize: 11, titleFontSize: 14, titleColor: HEX.dk2,
  catGridLine: { style: 'none' } };

// 常用數字
const R = D.results; const C2 = M.compare; const ts = M.test_stats; const HP = D.bestHP;
const linR = R[D.lin], annR = R[D.ann];
const fixedPred = E.fixed_amount_pred; const fxNames = Object.keys(fixedPred);
const kwBins = Object.entries(E.kw_by_amount_bin); const nSig = kwBins.filter(([, v]) => v.p < 0.05).length;
const ciExcl0 = C2.mae_diff_ci[0] > 0 || C2.mae_diff_ci[1] < 0;
const share = S.pen_share;
const keys = Object.keys(R), noBase = keys.filter(k => !k.startsWith('M0'));
const bestM = [...noBase].sort((a, b) => R[a].MAE_days - R[b].MAE_days)[0], bestA = [...noBase].sort((a, b) => R[b].ACC - R[a].ACC)[0];
const JC = M.judge_ceiling, LGB = M.lgb_hp;
const DA = DY.acc, M6r = DA['M6 天數分類模型'], SC = DY.same_case, TL = DY.tolerance;
const [laMu, laSd] = M.amount_norm;

// =====================================================================
// 封面
// =====================================================================
pres.addSection({ title: '封面' }); secName = '封面';
let s = pres.addSlide({ masterName: 'TITLE', sectionTitle: secName });
s.addText(TITLE, { placeholder: 'title' });
s.addText(`期末專題報告（${VER}）｜資料期間 2019/01–2026/11｜判決書 ${n0(D.nRaw)} 筆\n報告人：＿＿＿＿＿＿　　指導教師：＿＿＿＿＿＿`, { placeholder: 'body' });
note(s, '開場：這份報告用 11 萬多份法院判決書，研究「偷東西被判多重」這件事，並比較各地法院的差異，最後用人工神經網路做預測。');

// =====================================================================
// 開場
// =====================================================================
pres.addSection({ title: '開場' }); secName = '開場';
s = content('一句話說明這份研究');
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: MX, y: 1.5, w: CW, h: 1.6, fill: { color: HEX.lt2 }, line: { color: HEX.lt2 }, rectRadius: 0.08 });
para(s, '**偷了同樣多的錢，在臺灣不同地方的法院，會不會被判得不一樣重？**\n我們讓電腦讀完 11 萬多份判決書，把每一件案子整理成數字，再用統計方法與人工智慧模型回答這個問題。', MX + 0.4, 1.7, CW - 0.8, 1.3, 18);
const qs = [['金額與刑度', '偷的錢越多，會被判多重？'], ['時間趨勢', '2019 到 2026 年，量刑有沒有變重或變輕？'], ['各地法院', '偷同樣金額，在不同法院會不會判得不一樣？'], ['AI 預測', '人工神經網路能不能預測刑度？和傳統方法差在哪？']];
qs.forEach(([h, t], i) => card(s, MX + i * 3.08, 3.5, 2.88, 2.9, h, t, i + 1, 15));
note(s, '四個問題中，第三個「偷同樣金額，各地法院判得一樣嗎」是本研究的核心。');

s = content('報告地圖');
const mapItems = [['基礎知識', '竊盜罪、三種刑罰、刑度怎麼換算'], ['資料來源', '用程式自動下載 11 萬份判決'], ['資料清洗', '把文章變成表格：抽出金額、刑度、各種情狀'],
  ['建模準備', '對數、標準化、編碼、切分資料'], ['訓練方式', '線性迴歸、決策樹、人工神經網路'], ['預測結果', '模型成績單、準確率的上限'],
  ['各法院對比', '偷同樣金額，各地院判得一樣嗎？'], ['延伸分析與結論', '情狀、經濟狀況、緩刑、線上預測器']];
mapItems.forEach(([h, t], i) => {
  const col = i % 4, row = Math.floor(i / 4), x = MX + col * 3.08, y = 1.5 + row * 2.65;
  card(s, x, y, 2.88, 2.4, h, t, i + 1, 15);
});

// =====================================================================
// 基礎知識
// =====================================================================
section('基礎知識', '先認識竊盜罪、三種刑罰，以及本研究怎麼比較「判得多重」');
s = content('什麼是竊盜罪？普通竊盜與加重竊盜');
table(s, ['', '普通竊盜（刑法第 320 條）', '加重竊盜（刑法第 321 條）'], [
  ['常見情形', '在超商拿走商品、騎走路邊腳踏車', '闖進別人家、帶刀、三人以上一起偷'],
  ['法律規定的刑罰', '5 年以下有期徒刑、拘役，或 50 萬元以下罰金', '6 個月以上、5 年以下有期徒刑'],
  ['可以只判罰金嗎？', '可以', '不行，至少 6 個月徒刑'],
  ['本研究', '✔ 分析對象', '✘ 排除'],
], MX, 1.5, CW, [2.4, 4.85, 4.85], 15, 0.55);
plainBox(s, MX, 4.4, 5.9, 2.3, '加重竊盜的「起跳刑度」就比普通竊盜高很多，兩種案子放在一起比，就像把國中和高中的考試分數混在一起比，比不出意義。');
techBox(s, 6.8, 4.4, 5.93, 2.3, ['主文出現「加重竊盜」或「侵入住宅／攜帶兇器／結夥三人以上……而犯竊盜罪」即排除', '同時排除「未遂」（沒偷成功）的案件']);
note(s, '先說明為什麼只看普通竊盜：加重竊盜的法定刑是 6 個月以上，不能判拘役或罰金，量刑基準完全不同。');

s = content('三種刑罰：罰金、拘役、有期徒刑');
card(s, MX, 1.45, 3.9, 2.55, '罰金：繳錢', '判決寫「罰金 5,000 元」。\n繳不出來就要「易服勞役」：用勞動抵錢，通常每 1,000 元折算 1 天。', null, 14);
card(s, MX + 4.12, 1.45, 3.9, 2.55, '拘役：短期關押', '1 天到 59 天。\n可以「易科罰金」：用錢換掉關押，通常每 1 天折算 1,000 元。', null, 14);
card(s, MX + 8.24, 1.45, 3.9, 2.55, '有期徒刑：坐牢', '2 個月以上。判 6 個月以下可以易科罰金；判 2 年以下、沒有前科的人，法官也可能給「緩刑」。', null, 14);
plainBox(s, MX, 4.25, 5.9, 2.45, '輕重順序大致是：罰金 < 拘役 < 有期徒刑。普通竊盜三種都可能判，法官的選擇空間很大，所以很適合研究「判得一不一樣」。');
techBox(s, 6.8, 4.25, 5.93, 2.45, ['易科罰金：刑法第 41 條，標準為每日 1,000、2,000 或 3,000 元', '易服勞役：刑法第 42 條，罰金不繳時以勞役折抵', `本研究資料中，易科罰金 ${pct(PRE.conv.yike_rate['1,000 元'] / PRE.conv.yike_n, 1)} 採每日 1,000 元`]);

s = content('為什麼要把刑罰換算成「天數」？');
plainBox(s, MX, 1.45, 5.6, 2.6, '三種刑罰的單位不同：罰金是「元」、拘役是「日」、徒刑是「月」。要比較輕重，必須先換成同一把尺。本研究統一換算成「日」。');
table(s, ['判決寫的', '換算方式', '換算結果'], [['罰金 5,000 元', '5,000 ÷ 1,000（易服勞役標準）', '5 日'], ['拘役 20 日', '直接使用', '20 日'], ['有期徒刑 3 月', '3 × 30', '90 日'], ['有期徒刑 1 年 2 月', '14 × 30', '420 日']],
  6.5, 1.45, 6.23, [2.0, 2.7, 1.53], 15, 0.5);
techBox(s, MX, 4.35, CW, 2.35, ['罰金依判決本身的「易服勞役」標準換算（多數為 1,000 元折算 1 日；少數 2,000、3,000 元依實際標準）', '有期徒刑以每月 30 日計算；這是簡化假設，用來讓三種刑罰排在同一條數線上',
  `換算後的刑度中位數為 ${n0(S.sent_median)} 日：一半的案件刑度在 ${n0(S.sent_median)} 日以下`]);

s = content('2019 年修法：本研究只看「新法」判決');
flow(s, [['修法前', '罰金上限只有 1.5 萬元左右（舊法折算）'], ['2019/5/29 修正', '刑法第 320 條修正，罰金上限提高到 50 萬元'], ['2019/5/31 生效', '之後犯罪的案件，適用新法'], ['本研究', '只保留適用新法的判決，避免新舊混雜']], MX, 1.5, CW, 2.1, 14);
plainBox(s, MX, 3.95, 5.9, 2.75, '修法就像換了計分規則。如果有的案件用舊規則、有的用新規則，放在一起比較就不公平。修法後才判決、但犯罪發生在修法前的案件，法院會依「從舊從輕」原則適用舊法，這些也要排除。');
techBox(s, 6.8, 3.95, 5.93, 2.75, ['第一層：判決日期早於 2019/05/31 → 排除', '第二層：全文出現「修正前刑法第 320 條」等文字 → 排除', `第二層排除 ${n0(funnel.find(f => f.step.includes('未依舊法')).removed)} 筆`]);

s = content('法官怎麼決定判多重？刑法第 57 條');
plainBox(s, MX, 1.45, 5.3, 5.25, '法律只給一個範圍（例如「5 年以下」），實際判多重由法官考量各種情況決定，這叫「量刑」。\n\n例如：偷很多次的人通常判比較重；有道歉、賠償的人通常判比較輕。\n\n本研究把判決書裡寫到的這些情況，整理成電腦看得懂的「是／否」欄位。');
table(s, ['刑法第 57 條考量', '本研究對應的欄位'], [['犯罪所生損害', '竊取金額、竊取標的'], ['品行（素行）', '累犯、竊盜前科、素行良好'], ['犯罪後態度', '坦承、和解／賠償、贓物發還'], ['生活狀況', '經濟狀況、無業'], ['犯罪手段', '共同犯罪、超商行竊、交通工具'], ['其他', '高齡、身心障礙、外國籍、簡易程序']],
  6.2, 1.45, 6.53, [2.6, 3.93], 15, 0.62);

// =====================================================================
// 研究動機
// =====================================================================
section('研究動機', '為什麼選竊盜判決？跟司法院的量刑系統有什麼不同？');
s = content('報告發想：為什麼選竊盜判決');
card(s, MX, 1.45, 3.9, 2.6, '量刑一致性', '新聞常見「換一個法官就判不一樣」。判決是否一致，會影響大家對法院的信任。');
card(s, MX + 4.12, 1.45, 3.9, 2.6, '普通竊盜最適合', '案件量大（每年上萬件）、案情單純、金額可以用數字比較，刑罰從罰金到徒刑都有。');
card(s, MX + 8.24, 1.45, 3.9, 2.6, '課程技能的綜合練習', '原始文字 → 資料清洗（正規表示式、NumPy）→ 特徵工程 → 預測模型 → PyTorch 深度學習。');
plainBox(s, MX, 4.3, CW, 2.4, '判決書是公開的，但是是一篇一篇的文章，沒有整理成表格。這份研究的工作，就是把十幾萬篇文章變成可以計算的資料，再回答「判得一不一樣」。');

s = content('司法院已經有「量刑資訊系統」，我們有什麼不同？');
table(s, ['', '司法院事實型量刑資訊系統', '本研究'], [
  ['用途', '查詢工具：幫個案找相近判決', '研究：檢驗各地院是否一致，並建立預測模型'],
  ['比較法院', '自己設定條件，一個一個法院查', '一次比較全部法院，附信賴區間與統計檢定'],
  ['樣本數', '條件設越多，符合的判決越少', '用模型同時考慮所有條件，不把資料切碎'],
  ['竊取金額', '分級，最低一級是「未滿 1 萬元」', '用實際金額（元），看得出 1 萬元以下的差異'],
  ['新舊法', '只能用年度篩選', '讀全文判斷，排除適用舊法的判決'],
], MX, 1.45, CW, [1.8, 4.9, 5.43], 15, 0.55);
plainBox(s, MX, 4.95, CW, 1.75, '系統像「查價網站」：輸入條件，看看類似案件的行情；本研究像「市場調查」：系統性地檢驗各地法院的判決是不是一致。兩者互補。', 15);
note(s, '老師可能會問和司法院量刑系統的差別：系統可以篩法院，但要自己逐院查、條件多樣本就少；我們用模型一次控制所有條件比較全部法院。');

const SB = E.sys_bracket; const fbk = Object.keys(SB.fine_bins);
s = content('關鍵差異：系統的金額分級太粗');
img(s, 'fig28_sys_bracket.png', MX, 1.35, 8.6, 3.75, '金額分級比較');
stat(s, 9.5, 1.45, 3.23, pct(SB.below10k, 0), '的案件，在系統裡都屬於「未滿 1 萬元」同一級');
stat(s, 9.5, 3.1, 3.23, `${n0(SB.fine_bins[fbk[0]].median)} → ${n0(SB.fine_bins[fbk[fbk.length - 1]].median)} 日`, '同一級內：偷不到 100 元 vs 3 千～1 萬元的刑度中位數', HEX.accent2, 1.75);
plainBox(s, MX, 5.3, CW, 1.4, '在系統裡，「偷 50 元」和「偷 9,000 元」是同一級；但實際上兩者的刑度差了好幾倍。本研究用實際金額，才看得出這個差距。', 15);

// =====================================================================
// 資料來源
// =====================================================================
section('資料來源', '用程式自動下載司法院公開的判決書');
s = content('資料從哪裡來？');
stat(s, MX, 1.45, 2.9, n0(D.nRaw), '下載的判決書（份）');
stat(s, MX + 3.08, 1.45, 2.9, '22', '所地方法院', HEX.accent2);
stat(s, MX + 6.16, 1.45, 2.9, '95', '個月（2019/01–2026/11）', HEX.accent2);
stat(s, MX + 9.24, 1.45, 2.9, n0(D.nClean), '清洗後可分析的案件', HEX.accent5);
plainBox(s, MX, 3.2, 5.9, 3.5, '司法院的「裁判書查詢系統」公開所有判決。一份一份用滑鼠點下載要好幾個月，所以我們寫程式，讓電腦自動查詢、自動翻頁、自動下載。');
table(s, ['查詢條件', '設定'], [['案件類別', '刑事'], ['裁判案由', '竊盜'], ['主文', '犯竊盜罪（「犯加重竊盜罪」不會命中）'], ['查詢方式', '每個法院、每個月各查一次']], 6.8, 3.2, 5.93, [1.8, 4.13], 15, 0.5);
note(s, '司法院資料開放平臺從執行環境連不上，所以改用程式自動查詢裁判書系統。');

s = content('網路爬蟲：讓程式代替我們點網頁');
flow(s, [['打開查詢頁', '取得網頁表單的通行碼（__VIEWSTATE）'], ['送出條件', '用 POST 把法院、月份、案由送給伺服器'], ['拿到結果代碼', '伺服器回傳一個查詢代碼 q'], ['逐頁讀清單', '每頁 20 筆，一頁一頁讀出判決連結'], ['下載全文', '存成 JSON 檔：每個法院 × 月份一個檔']], MX, 1.45, CW, 2.4, 13);
plainBox(s, MX, 4.1, 5.9, 2.6, '「爬蟲」就是一個會自己上網的程式：它照著我們寫好的步驟，模仿人點按鈕、翻頁、存檔，速度比人快幾千倍。');
techBox(s, 6.8, 4.1, 5.93, 2.6, ['Python requests 套件，6 個執行緒同時下載', '下載失敗自動重試；中斷後可從上次進度繼續（續傳）', '網站是 ASP.NET 表單：必須先拿 __VIEWSTATE 才能送出查詢']);

s = content('下載時遇到的困難與解法');
table(s, ['困難', '原因', '解法'], [
  ['一次最多只顯示 500 筆', '系統限制', '拆成「每個法院 × 每個月」查詢'],
  ['離島法院查不到資料', '澎湖、金門、連江的主文欄沒有建立索引', '改成只用「案由」查詢'],
  ['少於 20 筆時沒有寫總筆數', '網頁不顯示「共 N 筆」', '直接數清單中的連結數量'],
  ['部分月份主文未建索引', '同上', '查到 0 筆時自動改用案由重查'],
  ['程式執行到一半中斷', '環境重新啟動', '每個檔案存好再下一個，可從中斷處繼續'],
], MX, 1.45, CW, [3.4, 4.2, 4.53], 15, 0.55);
plainBox(s, MX, 5.0, CW, 1.7, '資料科學的工作很多花在這種「意料之外的狀況」：每發現一個問題，就要修改程式、重新下載，並確認沒有遺漏。', 15);

// =====================================================================
// 資料清洗
// =====================================================================
section('資料清洗', '從 11 萬份判決全文，變成一張可以計算的表格');
s = content('整體流程');
img(s, 'fig00_pipeline.png', MX, 1.4, CW, 3.8, '研究流程圖');
plainBox(s, MX, 5.3, CW, 1.4, '每一步都是一支獨立的 Python 程式：02_parse.py 讀判決抽出欄位，03_clean.py 依序套用排除條件，所以可以清楚說明每一步刪掉了多少案件、為什麼刪。', 14);

s = content('一份判決書長什麼樣子？');
card(s, MX, 1.45, 3.9, 2.9, '主文', '法院的結論：判什麼罪、判多重。\n例如「○○犯竊盜罪，處拘役二十日，如易科罰金，以新臺幣壹仟元折算壹日」。', null, 14);
card(s, MX + 4.12, 1.45, 3.9, 2.9, '犯罪事實', '發生了什麼事：何時、何地、偷了什麼、價值多少。\n例如「竊取……飲料 2 瓶（價值新臺幣 70 元）」。', null, 14);
card(s, MX + 8.24, 1.45, 3.9, 2.9, '理由', '為什麼這樣判：有沒有前科、是不是累犯、是否坦承、是否和解賠償等。', null, 14);
plainBox(s, MX, 4.6, CW, 2.1, '三個部分各自提供不同的資訊：刑度從「主文」抽，金額和偷的東西從「犯罪事實」抽，各種加重減輕的情況從「理由」抽。', 15);

const ex = PRE.example;
s = content('一份判決書如何變成一列資料');
head(s, '處理前：原始判決（節錄，姓名已遮蔽）', MX, 1.35, 6.1, HEX.dk2, 15);
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: MX, y: 1.85, w: 6.1, h: 3.45, fill: { color: HEX.lt2 }, line: { color: LINE }, rectRadius: 0.06 });
s.addText([{ text: '主文　', options: { bold: true, color: HEX.accent2 } }, { text: ex.main, options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
  { text: '犯罪事實　', options: { bold: true, color: HEX.accent2 } }, { text: ex.fact.slice(0, 150) + '……' }],
  { x: MX + 0.2, y: 2.0, w: 5.7, h: 3.15, fontSize: 14, color: HEX.dk1, valign: 'top', isTextBox: true, margin: 0, fontFace: FONT });
head(s, '處理後：表格中的一列', 7.1, 1.35, 5.6, HEX.dk2, 15);
const fl = ex.flags;
table(s, ['欄位', '值'], [['法院', ex.court], ['刑種 / 刑度', `${ex.pen_type} / ${n1(ex.sent_days)} 日`], ['竊取金額', `${n0(ex.amount)} 元`], ['竊取標的', ex.item_cat],
  ['累犯 / 坦承 / 發還', `${+fl.recidivist} / ${+fl.confess} / ${+fl.returned}`], ['和解 / 超商行竊', `${+fl.settled} / ${+fl.supermarket}`]], 7.1, 1.85, 5.63, [2.5, 3.13], 15, 0.5);
plainBox(s, MX, 5.5, CW, 1.2, '「1」代表「是」、「0」代表「否」。11 萬份判決都這樣處理後，就變成一張很大的表格。', 14);

s = content('正規表示式：文字的「搜尋規則」');
plainBox(s, MX, 1.45, 5.6, 2.9, '一般的搜尋只能找固定的字；正規表示式（regex）可以找「某種樣子」的字。\n例如：「拘役」後面接著「一串數字」再接「日」。這樣不管判 5 日還是 55 日，都能用同一條規則找出來。');
code(s, '規則：拘役(\\d+)日\n\n原文：…處拘役20日，如易科罰金…\n結果：抓到「20」\n\n原文：…處拘役55日…\n結果：抓到「55」', 6.5, 1.45, 6.23, 2.9, 15);
techBox(s, MX, 4.6, CW, 2.1, ['\\d+ 代表「一個以上的數字」；括號 ( ) 代表要把這段取出來', '本研究用 Python 的 re 模組，寫了數十條規則：刑度、金額、累犯、和解、竊取標的……', '每條規則都經過人工抽查修正（例如排除「否認累犯」這種反面敘述）']);

s = content('文字正規化：先把文字整理乾淨');
table(s, ['問題', '原文範例', '處理方式'], [['數字中間斷行', '現金3,⏎100元', '移除所有空白與換行'], ['全形數字', '１，２００元', '全形轉成半形'], ['插入語', '新臺幣（下同）700元', '規則允許中間出現「（下同）」'],
  ['國字大寫數字', '拘役伍拾伍日、壹萬貳仟元', '自己寫 cn2num() 函式轉換'], ['附錄的法條', '50萬元以下罰金', '抽金額前先刪除'], ['民國年', '113 年', '加 1911 → 西元 2024 年']],
  MX, 1.45, 8.0, [2.0, 3.2, 2.8], 15, 0.5);
plainBox(s, 8.9, 1.45, 3.83, 5.25, '電腦很「死腦筋」：「１」和「1」對它來說是兩個不同的字，數字中間多一個換行也會認不出來。\n\n所以在抽取資料前，要先把各種寫法統一，這一步叫做「正規化」。');

s = content('國字數字轉換：cn2num()');
flow(s, [['切段', '「壹萬貳仟伍佰」→「壹萬」｜「貳仟伍佰」'], ['萬以上', '壹 × 10,000 = 10,000'], ['萬以下', '貳 × 1,000 + 伍 × 100 = 2,500'], ['相加', '10,000 + 2,500 = 12,500']], MX, 1.45, CW, 1.75, 15);
plainBox(s, MX, 3.45, 6.0, 3.25, '判決常寫「壹萬貳仟伍佰元」。我們寫了一個函式，把國字數字轉成阿拉伯數字。\n方法和我們讀數字一樣：先找「萬」切成兩段，每段把「數字 × 單位（十、百、千）」加起來，最後再相加。阿拉伯數字和國字混寫（1萬2,000）也能處理。');
table(s, ['原文', '轉換結果'], [['拘役伍拾伍日', '55 日'], ['有期徒刑壹年貳月', '14 個月'], ['新臺幣1萬2,000元', '12,000 元'], ['3.5萬元', '35,000 元'], ['一千五百元', '1,500 元']], 6.85, 3.45, 5.88, [3.5, 2.38], 15, 0.52);

s = content('最難的一步：抽出「竊取金額」');
flow(s, [['先找總額', '「合計／共計／總計……X 元」→ 取最大值'], ['再找各項', '「價值／市價／現金……X 元」→ 相同數字只算一次，再加總'], ['最後找沒收金額', '前兩者都沒有 → 用主文「犯罪所得新臺幣 X 元沒收」']], MX, 1.45, CW, 2.0, 14);
table(s, ['判決原文片段', '抽到的金額', '原因'], [['每片價值60元，合計價值17,640元', '17,640', '總額優先'], ['現金3,100元……所竊之現金3,100元', '3,100', '同一筆錢提了兩次，只算一次'],
  ['價值分別為13,800元、18,800元', '32,600', '「分別為」兩筆都算'], ['和解並賠償新臺幣5,000元', '不算', '這是賠償金，不是偷的錢'], ['以新臺幣壹仟元折算壹日', '不算', '這是易科罰金的標準']], MX, 3.7, 8.4, [4.2, 1.6, 2.6], 14, 0.48);
plainBox(s, 9.25, 3.7, 3.48, 3.0, `判決中會出現很多「X 元」，不一定是偷的錢。程式會看金額前面 12 個字，出現「罰金、折算、賠償、和解」等字就跳過。`, 14);

s = content('情狀旗標：16 個「是／否」欄位');
table(s, ['類別', '欄位（1 = 是，0 = 否）'], [['前科', '累犯、依累犯加重、竊盜前科、素行良好'], ['犯後態度', '坦承、和解／賠償、贓物發還'], ['犯罪情節', '共同犯罪、超商行竊、涉及交通工具、竊取現金'],
  ['被告特徵', '外國籍、身心障礙、高齡、無業'], ['程序', '簡易判決程序']], MX, 1.45, 7.6, [1.7, 5.9], 15, 0.55);
plainBox(s, 8.5, 1.45, 4.23, 2.9, '每個旗標都用一組關鍵字規則判斷。例如判決寫「坦承犯行」，坦承欄就填 1。');
techBox(s, MX, 4.95, CW, 1.75, ['**否定語境規則**：「累犯」可能出現在「檢察官主張累犯，但本院認為不構成」，這時不能算累犯，所以要檢查前後文的否定詞', '經濟狀況（貧困／勉持／小康以上／未載明）與 10 類竊取標的，也用相同方式抽取'], 14);

s = content('案件細節：再多 12 個「是／否」欄位');
table(s, ['類別', '欄位（1 = 是，0 = 否）'], [['前案細節', '前案曾入監執行、前案曾合併執行、有其他罪前案（酒駕、毒品等）、與毒品有關'], ['行竊方式', '接續多次下手、偷了多樣東西、徒手、使用工具、撿拾回收物'], ['時間地點', '夜間或凌晨、在住處內、停車場／路邊']],
  MX, 1.45, 7.6, [1.7, 5.9], 15, 0.62);
plainBox(s, 8.5, 1.45, 4.23, 2.9, '分析判決文字時發現，還有一些細節會讓刑度變重或變輕，例如「接續多次下手」比預測重，「撿拾回收物」比預測輕。把它們也整理成欄位，預測時就能多問使用者幾個問題。', 14);
techBox(s, MX, 4.25, CW, 2.45, ['**防止偷看答案**：只在刪除主文，以及刪除提到刑度、易科罰金、易服勞役、緩刑、沒收、刑法第 41／42／74 條的句子之後的本文中尋找', '**竊盜前科規則放寬**：原本會漏掉「前有 18 次因竊盜」這類寫法，現在一併補抓', '這 12 個欄位放在特徵的最後，不參與兩兩交互作用，避免網頁模型檔案過大'], 14);
note(s, '這一頁回應「資料給得越細，模型能不能越準」：先從判決文字找出有影響的細節，再變成可以讓使用者勾選的欄位。');

s = content('排除條件：清洗漏斗');
s.addChart(pres.charts.BAR, [{ name: '剩餘筆數', labels: funnel.map(f => f.step), values: funnel.map(f => Number(f.after)) }], {
  x: MX, y: 1.35, w: 7.4, h: 5.5, barDir: 'bar', catAxisOrientation: 'maxMin', chartColors: [HEX.accent2], showValue: true, dataLabelPosition: 'outEnd',
  dataLabelFormatCode: '#,##0', valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, barGapWidthPct: 40, ...CHART, catAxisLabelFontSize: 11, dataLabelColor: HEX.dk1 });
const fz = funnel.slice(1), big2 = [...fz].sort((a, b) => b.removed - a.removed).slice(0, 3);
head(s, '刪除最多的三步', 8.3, 1.4, 4.43, HEX.dk2, 16);
bullets(s, big2.map(f => `**${f.step}**（−${n0(f.removed)}）：${f.note}`), 8.3, 1.9, 4.43, 3.2, 14);
stat(s, 8.3, 5.3, 4.43, pct(D.nClean / D.nRaw), `保留比例（${n0(D.nClean)} / ${n0(D.nRaw)}）`, HEX.accent5);
note(s, '漏斗圖：每一條是經過一個排除條件後剩下的案件數，可以清楚說明每一步刪了多少。');

s = content('為什麼刪掉這麼多？');
plainBox(s, MX, 1.45, 5.9, 5.25, '為了「公平比較」，我們只留下最單純的案件：\n（1）一位被告、只犯一次普通竊盜\n（2）適用新法\n（3）判決有寫出偷了多少錢\n\n如果一份判決同時判了好幾個罪，就無法知道「偷這次」被判多重。寧可樣本少一點，也要確保每一筆資料都比得起來。');
techBox(s, 6.8, 1.45, 5.93, 5.25, ['**數罪併罰**：主文出現「應執行」「又犯」等 → 排除', '**多名被告**：無法對應誰偷了多少 → 排除', '**併科罰金**：徒刑加罰金，刑度無法換算成單一數字 → 排除', '**金額抽不到**：多半是判決本身沒寫價值（例如偷機車）', '**極端值**：刪除金額最高的 0.5%；刑度限制在 1 日到 7.5 年']);

s = content('缺失值與極端值');
img(s, 'fig27_missing_amount.png', MX, 1.35, 7.2, 4.3, '金額可抽取率');
plainBox(s, 8.1, 1.4, 4.63, 2.6, `「缺失值」就是表格裡空白的格子。約 ${pct(PRE.amount_rate_overall, 0)} 的判決抽得到金額；抽不到的通常是判決根本沒寫價值。`, 14);
techBox(s, 8.1, 4.2, 4.63, 2.5, ['金額無法合理猜測，所以不填補，只分析有金額的案件', '檢查各法院缺失率是否差很多，避免某些法院被系統性刪掉', '金額呈對數常態，用 log 尺度判斷極端值'], 13);

s = content('怎麼確定程式抽得對？人工抽查');
plainBox(s, MX, 1.45, 5.6, 5.25, `程式寫好後，隨機抽出判決，由人親自讀判決、填寫正確答案，再和程式的結果比對。\n\n第一輪抽查發現錯誤 → 修改規則 → 再重新抽 ${qa.n_new} 筆「沒看過」的判決獨立驗證。\n\n用沒看過的判決驗證，才不會因為「針對抽到的案件修規則」而高估正確率。`);
table(s, ['欄位', '第一輪', `獨立驗證（${qa.n_new} 筆）`], qa.items.map(i => [i.name, pct(i.v1 / qa.n, 0), pct(i.v3 / qa.n_new, 0)]), 6.5, 1.45, 6.23, [2.4, 1.6, 2.23], 15, 0.5);

s = content('外部驗證：和司法院量刑系統比對');
const PT = ['有期徒刑', '拘役', '罰金'];
s.addChart(pres.charts.BAR, [
  { name: '司法院系統', labels: PT, values: PT.map(k => VAL.system.rows[k].share * 100) },
  { name: '本研究', labels: PT, values: PT.map(k => VAL.ours_all[k].share * 100) }], {
  x: MX, y: 1.4, w: 6.4, h: 4.2, barDir: 'col', barGrouping: 'clustered', chartColors: ['9CA3AF', HEX.accent1], showValue: true, dataLabelPosition: 'outEnd',
  dataLabelFormatCode: '0.0"%"', valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: true, legendPos: 'b', legendFontSize: 13,
  showTitle: true, title: '刑種比例（%）', valAxisMinVal: 0, ...CHART, catAxisLabelFontSize: 14 });
plainBox(s, 7.3, 1.4, 5.43, 2.55, '用同樣條件（臺北地院、109–115 年、坦承犯行）查司法院系統，再和我們自己整理的資料比較，兩邊的刑種比例幾乎一樣。', 14);
techBox(s, 7.3, 4.15, 5.43, 2.55, [`系統 ${n0(VAL.system.n)} 筆／本研究 ${n0(VAL.ours_all.n)} 筆，刑種比例差距約 1 個百分點`, '代表自己寫的抽取程式，與官方的標註結果吻合', '筆數不同：本研究只保留單一被告、單一罪'], 13);
note(s, '這是用司法院系統做的外部驗證：同樣條件下，刑種比例差距約一個百分點，平均刑度幾乎相同。');

// =====================================================================
// 建模準備
// =====================================================================
section('建模準備', '把表格整理成模型看得懂的數字');
s = content('模型的輸入與輸出');
plainBox(s, MX, 1.45, 5.3, 5.25, '模型就像一個函數：給它「案件條件」（輸入），它算出「刑度」（輸出）。\n\n輸入的每一個欄位叫做「特徵」。本研究一共有 47 個特徵，再加上「哪一個法院」。\n\n輸出有兩個：刑度幾天（數字），以及判哪一種刑（三選一）。');
table(s, ['特徵', '內容', '個數'], [['竊取金額', 'log 金額、log 金額的平方', '2'], ['情狀旗標', '累犯、坦承、和解……', '16'], ['金額來源', '總額／各項加總／沒收金額', '3'], ['經濟狀況', '貧困／勉持／小康以上／未載明', '4'], ['竊取標的', '機車、腳踏車、手機、食品……', '10'], ['案件細節', '前案入監、接續犯、徒手、夜間……', '12'], ['審理法院', '22 所地方法院', '1']],
  6.2, 1.45, 6.53, [1.6, 3.93, 1.0], 15, 0.5);
para(s, '**不使用判決年度**：預測的是「未來」的案件，年度只會讓模型記住過去某一年的平均。', 6.2, 5.95, 6.53, 0.8, 14);

s = content('對數轉換：把「差很多倍」變成「差幾格」');
img(s, 'fig26_log_transform.png', MX, 1.35, 7.0, 4.4, '對數轉換前後');
plainBox(s, 7.9, 1.4, 4.83, 2.8, '金額從 10 元到 30 萬元，差了三萬倍。取 log₁₀ 以後：\n10 元 → 1、100 元 → 2、1,000 元 → 3、10,000 元 → 4。\n每多一格就是「乘以 10 倍」。', 14);
techBox(s, 7.9, 4.4, 4.83, 2.3, [`偏態係數：金額 ${n1(PRE.skew.amount)} → ${n2(PRE.skew.log_amount)}；刑度 ${n1(PRE.skew.sent)} → ${n2(PRE.skew.log_sent)}`, '刑度用 log(1 + 日數)，加 1 是為了避免 log(0)', '偏態接近 0 代表分布接近對稱'], 13);
note(s, '偏態係數是用來衡量資料有多「歪」：數字越大代表少數極大值把分布拉得越長。取 log 後接近 0，模型比較容易學。');

s = content('標準化：讓每個特徵用同一把尺');
plainBox(s, MX, 1.45, 5.6, 3.0, '有的特徵範圍是 1 到 5（log 金額），有的只有 0 或 1（旗標）。如果不處理，範圍大的特徵會「聲音比較大」。\n標準化就是把每個特徵換成「比平均高或低幾個標準差」，大家都在同一個尺度上。');
code(s, `z = (x − 平均) ÷ 標準差\n\n例：偷 1,000 元 → log₁₀ = 3.000\n訓練集平均 = ${n3(laMu)}，標準差 = ${n3(laSd)}\nz = (3.000 − ${n3(laMu)}) ÷ ${n3(laSd)} = ${n2((3 - laMu) / laSd)}`, 6.5, 1.45, 6.23, 3.0, 15);
techBox(s, MX, 4.7, CW, 2.0, ['**只用訓練集**計算平均與標準差，再套用到驗證集與測試集', '如果用了測試集的資訊，等於考試前偷看考卷，這叫「資料洩漏」（data leakage）']);

s = content('One-hot 編碼與 Embedding：把「類別」變成數字');
head(s, 'One-hot：一個類別拆成好幾個 0/1 欄位', MX, 1.4, 6.2, HEX.dk2, 16);
table(s, ['經濟狀況', '貧困', '勉持', '小康以上', '未載明'], [['貧困', '1', '0', '0', '0'], ['勉持', '0', '1', '0', '0'], ['小康以上', '0', '0', '1', '0'], ['未載明', '0', '0', '0', '1']], MX, 1.9, 6.0, [1.6, 1.1, 1.1, 1.1, 1.1], 15, 0.45);
plainBox(s, MX, 4.4, 6.0, 2.3, '不能把「貧困 = 1、勉持 = 2、小康 = 3」直接當數字用，因為類別之間沒有「加減」的意義。One-hot 讓每個類別有自己的開關。', 14);
head(s, 'Embedding：讓模型自己學法院的「座標」', 6.95, 1.4, 5.78, HEX.dk2, 16);
plainBox(s, 6.95, 1.9, 5.78, 2.3, `每個法院用 ${HP.d_court} 個數字表示，一開始是隨機的，訓練時模型會自己調整。量刑風格相近的法院，數字也會變得相近。`, 14);
techBox(s, 6.95, 4.4, 5.78, 2.3, ['線性模型與 LightGBM：法院用 one-hot（22 欄）', `ANN：法院用 nn.Embedding(22, ${HP.d_court})，參數跟著網路一起訓練`], 14);

s = content('切分資料：練習題、模擬考、正式考試');
const st = PRE.split_table, spl = [['訓練集 70%', 0.70, HEX.accent2, '練習題：模型從這裡學'], ['驗證集 15%', 0.15, HEX.accent1, '模擬考：挑選設定、決定何時停'], ['測試集 15%', 0.15, HEX.accent5, '正式考試：最後只考一次']];
let bx = MX;
spl.forEach(([t, f, c, d]) => { const w = CW * f; s.addShape(pres.shapes.RECTANGLE, { x: bx, y: 1.5, w, h: 0.9, fill: { color: c }, line: { color: 'FFFFFF', width: 2 } });
  s.addText(t, { x: bx, y: 1.5, w, h: 0.9, fontSize: 16, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', isTextBox: true, margin: 0, fontFace: FONT });
  para(s, d, bx + 0.05, 2.5, w - 0.1, 0.8, 14, { align: 'center' }); bx += w; });
table(s, ['資料集', '筆數', '罰金', '拘役', '有期徒刑'], ['訓練集', '驗證集', '測試集'].map(k => [k, n0(st[k].n), pct(st[k].fine), pct(st[k].det), pct(st[k].prison)]), MX, 3.5, 6.8, [1.6, 1.3, 1.3, 1.3, 1.3], 15, 0.45);
plainBox(s, 7.7, 3.5, 5.03, 3.2, '如果用練習題來打分數，模型可能只是「背答案」。所以測試集從頭到尾不參與訓練，只在最後評估一次，成績才可信。\n三份資料的刑種比例幾乎一樣，代表切得很平均。', 14);
note(s, '用固定亂數種子 seed = 42 隨機切分，所有模型使用完全相同的切分，成績可以直接比較。');

// =====================================================================
// 訓練方式
// =====================================================================
section('訓練方式', '從最簡單的「猜平均」，到 PyTorch 人工神經網路');
s = content('模型要預測兩件事');
card(s, MX, 1.45, 5.9, 2.4, '迴歸：刑度是幾天？', '答案是一個數字，例如 23.7 日。\n實際預測 log(1 + 日數)，評估時再換回「日」。', 1, 15);
card(s, 6.8, 1.45, 5.93, 2.4, '分類：判哪一種刑？', '答案是三選一：罰金、拘役、有期徒刑。\n模型輸出三種的機率，例如 50%、45%、5%。', 2, 15);
table(s, ['模型', '一句話說明'], [['M0 平均數 baseline', '永遠猜「平均」，當作比較的基準'], ['M1 線性迴歸', '畫一條最接近資料的「直線」（NumPy 手寫）'], ['M2 交互作用迴歸', '直線之外，再考慮「組合效果」'], ['M3 LightGBM', '很多棵「決策樹」一棵接一棵修正錯誤'], ['M4 ANN 集成', '5 個 PyTorch 人工神經網路取平均'], ['M5 綜合集成', '表現最好的 3 個模型取平均'], ['M6 天數分類', '直接猜「最可能判幾天」']],
  MX, 4.05, CW, [3.2, 8.93], 14, 0.37);

s = content('怎麼替模型打分數？');
card(s, MX, 1.45, 3.9, 2.75, 'MAE（平均絕對誤差）', '平均每件案子猜錯幾天。\n例：實際 10、20、30 日，猜 12、15、30 日 → 錯 2、5、0 → MAE = 2.33 日。\n越小越好。', null, 14);
card(s, MX + 4.12, 1.45, 3.9, 2.75, 'R²（決定係數）', '比「永遠猜平均」好多少。\n0 = 和猜平均一樣；1 = 完全猜中。\n越大越好。', null, 14);
card(s, MX + 8.24, 1.45, 3.9, 2.75, '準確率與 macro-F1', '準確率：刑種猜對的比例。\nmacro-F1：三種刑各自算分數再平均，避免模型只會猜最常見的「拘役」。', null, 14);
plainBox(s, MX, 4.45, CW, 2.25, `舉例：本研究的 baseline（永遠猜平均）MAE 是 ${n1(R['M0 平均數 baseline'].MAE_days)} 日、準確率 ${pct(R['M0 平均數 baseline'].ACC, 0)}。這就是「什麼都不學」的成績，其他模型都要跟它比，才知道真正學到了多少。`, 15);

s = content('M0 baseline：永遠猜平均');
plainBox(s, MX, 1.45, 5.9, 3.0, '就像考試時每一題都猜 C。它不看任何案件條件，迴歸永遠猜訓練集的平均刑度，分類永遠猜最常見的「拘役」。\n它很笨，但很重要：一個模型如果連它都贏不了，就代表什麼都沒學到。');
stat(s, 6.8, 1.45, 2.85, `${n1(R['M0 平均數 baseline'].MAE_days)} 日`, 'baseline 的 MAE', HEX.accent3);
stat(s, 9.88, 1.45, 2.85, pct(R['M0 平均數 baseline'].ACC, 0), 'baseline 的刑種準確率', HEX.accent3);
stat(s, 6.8, 3.0, 2.85, `${n1(R[bestM].MAE_days)} 日`, `最好的模型 MAE（${short(bestM)}）`, HEX.accent5);
stat(s, 9.88, 3.0, 2.85, pct(R[bestA].ACC, 0), `最好的刑種準確率（${short(bestA)}）`, HEX.accent5);
plainBox(s, MX, 4.7, CW, 2.0, `從 baseline 到最好的模型，平均誤差從 ${n1(R['M0 平均數 baseline'].MAE_days)} 日降到 ${n1(R[bestM].MAE_days)} 日，刑種準確率從 ${pct(R['M0 平均數 baseline'].ACC, 0)} 升到 ${pct(R[bestA].ACC, 0)}：這就是模型從資料中學到的部分。`, 15);

s = content('M1 線性迴歸：找一條最接近資料的線');
plainBox(s, MX, 1.45, 5.6, 2.9, '國中數學的 y = ax + b，就是一條直線。線性迴歸把它擴充成很多個 x：\n刑度 = b₀ + b₁ × 金額 + b₂ × 累犯 + b₃ × 和解 + ……\n電腦會找出一組 b，讓所有案件的「預測」與「實際」差距最小。');
code(s, 'β = (XᵀX + λI)⁻¹ Xᵀy\n\nA1 = np.column_stack([np.ones(n), X])\nbeta = np.linalg.solve(\n    A1.T @ A1 + lam * np.eye(k),\n    A1.T @ y)', 6.5, 1.45, 6.23, 2.9, 14);
techBox(s, MX, 4.6, CW, 2.1, ['**正規方程式**：一步算出讓誤差平方和最小的係數，不需要反覆試；用 NumPy 自己寫，不靠現成套件', '**刑種分類**：自己寫 softmax 迴歸，用梯度下降訓練 400 回合，輸出三種刑的機率', `參數量 ${n0(C2.params_lin)} 個；每個係數都能直接解釋成「這個條件讓刑度增加或減少多少」`]);

s = content('M2 交互作用迴歸與 Ridge 正則化');
plainBox(s, MX, 1.45, 5.9, 2.8, '「交互作用」是組合效果：累犯偷 1 萬元，可能比「累犯的加重」加「1 萬元的加重」還要重。所以除了單一條件，也把「金額 × 累犯」這種乘積放進模型。');
plainBox(s, 6.8, 1.45, 5.93, 2.8, '特徵變多後，模型容易「死背」訓練資料。Ridge 正則化會懲罰太大的係數，讓模型不要對單一條件過度反應。');
techBox(s, MX, 4.5, CW, 2.2, [`加入金額 × 情狀、情狀 × 情狀、金額 × 法院等交互項，共 ${n0(R['M2 交互作用迴歸'].n_features)} 個特徵`, `Ridge：β = (XᵀX + λI)⁻¹Xᵀy，λ 從 1、10、100、1000 中以驗證集挑選，最佳 λ = ${M.inter_lambda}`, '刑種分類用 scikit-learn 的 LogisticRegression，正則化強度同樣以驗證集挑選']);

s = content('M3 LightGBM：一連串的是非題');
// 決策樹示意圖
box(s, 3.05, 1.45, 2.8, 0.62, '金額超過 5,000 元？', HEX.dk2, 14, 'FFFFFF', true);
line(s, 3.75, 2.07, 1.8, 2.75); line(s, 5.15, 2.07, 6.4, 2.75);
s.addText('否', { x: 2.2, y: 2.2, w: 0.5, h: 0.3, fontSize: 12, color: HEX.accent3, isTextBox: true, margin: 0, fontFace: FONT });
s.addText('是', { x: 5.95, y: 2.2, w: 0.5, h: 0.3, fontSize: 12, color: HEX.accent3, isTextBox: true, margin: 0, fontFace: FONT });
box(s, 0.6, 2.75, 2.5, 0.62, '是累犯？', HEX.accent2, 14, 'FFFFFF', true);
box(s, 5.1, 2.75, 2.6, 0.62, '已經和解？', HEX.accent2, 14, 'FFFFFF', true);
line(s, 1.2, 3.37, 1.22, 3.95); line(s, 2.5, 3.37, 2.7, 3.95); line(s, 5.7, 3.37, 5.4, 3.95); line(s, 7.1, 3.37, 7.25, 3.95);
box(s, 0.6, 3.95, 1.25, 0.6, '約 10 日', HEX.lt2, 13); box(s, 2.05, 3.95, 1.3, 0.6, '約 30 日', HEX.lt2, 13); box(s, 4.75, 3.95, 1.35, 0.6, '約 60 日', HEX.lt2, 13); box(s, 6.6, 3.95, 1.35, 0.6, '約 30 日', HEX.lt2, 13);
s.addText('決策樹示意（數字僅為說明用）', { x: 0.6, y: 4.7, w: 7.4, h: 0.3, fontSize: 11, color: HEX.accent3, isTextBox: true, margin: 0, fontFace: FONT });
plainBox(s, 8.3, 1.45, 4.43, 3.55, '一棵「決策樹」就是一連串的是非題，最後走到一個答案。\n「梯度提升」是一棵接一棵地種樹：第二棵專門修正第一棵猜錯的地方，第三棵再修正前兩棵……', 14);
techBox(s, MX, 5.15, CW, 1.55, [`隨機搜尋 16 組超參數；最佳：每棵樹 ${LGB.num_leaves} 個葉節點、學習率 ${LGB.learning_rate}，共 ${n0(LGB.rounds)} 棵樹`, '驗證集誤差 100 回合沒有改善就停止（early stopping）'], 14);

s = content('M4 人工神經網路：一個神經元在做什麼？');
// 神經元示意
const ins = [['金額', 1.55], ['累犯', 2.55], ['和解', 3.55]];
ins.forEach(([t, y]) => { circ(s, 0.7, y, 0.75, HEX.accent2, t, 12); line(s, 1.45, y + 0.375, 3.45, 2.925, HEX.accent3, 1.5); });
s.addText('× w₁', { x: 2.05, y: 1.95, w: 0.7, h: 0.3, fontSize: 12, color: HEX.dk1, isTextBox: true, margin: 0, fontFace: FONT });
s.addText('× w₂', { x: 2.2, y: 2.6, w: 0.7, h: 0.3, fontSize: 12, color: HEX.dk1, isTextBox: true, margin: 0, fontFace: FONT });
s.addText('× w₃', { x: 2.05, y: 3.45, w: 0.7, h: 0.3, fontSize: 12, color: HEX.dk1, isTextBox: true, margin: 0, fontFace: FONT });
circ(s, 3.45, 2.3, 1.25, HEX.accent1, '加總\n+ b', 14);
line(s, 4.7, 2.925, 5.4, 2.925, HEX.accent3, 2);
box(s, 5.4, 2.55, 1.5, 0.75, 'ReLU\n負數變 0', HEX.dk2, 13, 'FFFFFF', true);
line(s, 6.9, 2.925, 7.5, 2.925, HEX.accent3, 2);
circ(s, 7.5, 2.55, 0.75, HEX.accent5, '輸出', 12);
plainBox(s, 8.6, 1.45, 4.13, 3.3, '一個神經元：把每個輸入乘上「權重」w，加起來再加上 b，最後經過 ReLU（負數變 0、正數不變）。\n權重越大，代表這個輸入越重要。', 14);
techBox(s, MX, 5.0, CW, 1.7, [`本研究的網路：35 個特徵 + ${HP.d_court} 維法院 Embedding → 隱藏層 ${HP.hidden.join(' → ')} 個神經元 → 兩個輸出（刑度、刑種）`, `單一網路約 ${n0(M.ann_single.params)} 個參數（權重與 b），全部由訓練自動調整`], 14);

s = content('把神經元疊成網路：ANN 架構');
img(s, 'fig00_ann_arch.png', MX, 1.3, CW, 3.9, 'ANN 架構圖');
plainBox(s, MX, 5.3, 5.9, 1.4, '一層有很多神經元，好幾層疊起來就是「深度」學習。層數越多，越能學到複雜的組合。', 14);
techBox(s, 6.8, 5.3, 5.93, 1.4, ['每層：Linear → BatchNorm → ReLU → Dropout', '共用主幹，最後分成刑度與刑種兩個輸出頭'], 13);

s = content('ANN 怎麼學習？損失函數與梯度下降');
s.addChart(pres.charts.LINE, [{ name: '誤差', labels: ['-3', '-2.5', '-2', '-1.5', '-1', '-0.5', '0', '0.5', '1', '1.5', '2', '2.5', '3'], values: [9, 6.25, 4, 2.25, 1, 0.25, 0, 0.25, 1, 2.25, 4, 6.25, 9] }], {
  x: MX, y: 1.4, w: 5.4, h: 3.3, chartColors: [HEX.accent2], lineSize: 3, lineDataSymbol: 'none', valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false,
  showTitle: true, title: '誤差（損失）隨權重變化：目標是走到谷底', catAxisTitle: '權重', showCatAxisTitle: true, catAxisTitleFontSize: 12, catAxisTitleColor: HEX.dk1, ...CHART });
plainBox(s, 6.3, 1.4, 6.43, 3.3, '「損失」是模型目前猜錯的程度。想像站在山坡上、眼睛被蒙住：每次往腳下最陡的下坡方向走一小步，就會慢慢走到谷底，也就是誤差最小的地方。這就是「梯度下降」。\n每一步走多大叫「學習率」。', 14);
techBox(s, MX, 4.95, CW, 1.75, [`損失 = MSE（刑度的平方誤差）+ ${HP.lam} × Cross-Entropy（刑種的分類誤差）：兩個任務一起學`, `優化器 AdamW、學習率 ${HP.lr}；一次看 ${HP.batch} 件案件（batch），全部訓練資料看完一遍叫一個 epoch`], 14);

s = content('避免「死背」：防止過度擬合');
img(s, 'fig10_training_curves.png', MX, 1.35, 6.2, 3.6, '訓練曲線');
plainBox(s, 7.1, 1.4, 5.63, 3.55, '過度擬合就像只背考古題：練習題全對，換一份新考卷就不會了。\n看左圖：訓練集的誤差（虛線）一直下降，但驗證集（實線）降到某個點就不再改善，這時候就該停下來。', 14);
techBox(s, MX, 5.15, CW, 1.55, [`**Dropout ${HP.dropout}**：訓練時隨機關掉 ${n0(HP.dropout * 100)}% 的神經元，逼網路不要依賴少數幾個　**Weight decay ${HP.wd}**：懲罰太大的權重`, '**BatchNorm**：每層輸出重新標準化，訓練更穩定　**Early stopping**：驗證誤差 10 個 epoch 沒改善就停，還原最好的那一版'], 13);

s = content('超參數搜尋：模型的設定怎麼挑？');
table(s, ['#', '隱藏層', 'Dropout', '學習率', 'Weight decay', 'Emb', 'Batch', '驗證 MAE'], M.hp_top.slice(0, 6).map((r, i) => [i + 1, r.hidden, r.dropout, r.lr, r.wd, r.d_court, r.batch, n2(r.val_MAE_days)]), MX, 1.45, 7.6, [0.4, 1.4, 0.9, 0.9, 1.3, 0.7, 0.8, 1.2], 13, 0.42);
plainBox(s, 8.5, 1.45, 4.23, 3.3, '「參數」是模型自己學的（權重）；「超參數」是我們事先設定的，例如要幾層、每層幾個神經元、學習率多大。\n就像烤蛋糕：溫度和時間要自己決定，試幾組，挑最好吃的。', 14);
techBox(s, MX, 4.95, CW, 1.75, [`隨機搜尋（random search）：從 7 個面向的候選值中隨機抽 ${M.n_hp} 組設定，各訓練一次`, `只用驗證集挑選，**測試集完全不參與**；最佳：隱藏層 ${HP.hidden.join('-')}、Dropout ${HP.dropout}、學習率 ${HP.lr}、Embedding ${HP.d_court} 維`], 14);

s = content('集成：多問幾個人，再取平均');
plainBox(s, MX, 1.45, 5.9, 3.0, '同一個問題問一個人，可能剛好猜偏；問五個人再取平均，通常比較準。\n神經網路每次訓練的起點是隨機的，所以用 5 個不同的「亂數種子」各訓練一次，再把預測平均，這就是 M4 ANN 集成。');
stat(s, 6.8, 1.45, 2.85, `${n2(M.ann_single.MAE_days)} 日`, '單一 ANN 的 MAE', HEX.accent3);
stat(s, 9.88, 1.45, 2.85, `${n2(annR.MAE_days)} 日`, '5 個 ANN 集成的 MAE', HEX.accent5);
para(s, `M5 綜合集成：從 M1～M4 中挑驗證集最好的 3 個平均：${M.ens_members.map(short).join('、')}。`, 6.8, 3.15, 5.93, 1.2, 15);
techBox(s, MX, 4.7, CW, 2.0, ['亂數種子 42、1、2、3、4；同樣的超參數，只有初始權重與資料順序不同', '集成可以抵消各個模型的「隨機錯誤」，是機器學習競賽中最常見的技巧之一']);

// =====================================================================
// 預測結果
// =====================================================================
section('預測結果', '模型成績單，以及「準確率為什麼有上限」');
s = content('先看資料：偷越多，判越重');
img(s, 'fig04_amount_vs_sentence.png', MX, 1.35, 8.4, 4.3, '金額與刑度');
stat(s, 9.3, 1.45, 3.43, `+${n0(S.amount_double_effect_pct)}%`, '金額加倍，刑度增加（控制其他條件後）');
stat(s, 9.3, 3.1, 3.43, n2(S.spearman_amount_sent[0]), '金額與刑度的相關係數（Spearman）', HEX.accent2);
plainBox(s, MX, 5.8, CW, 0.9, `判決中：拘役 ${pct(share['拘役'], 0)}、罰金 ${pct(share['罰金'], 0)}、有期徒刑 ${pct(share['有期徒刑'], 0)}。偷越多，判有期徒刑的比例越高。`, 14);
note(s, 'Spearman 相關係數介於 -1 到 1，越接近 1 代表「一個變大、另一個也跟著變大」的關係越明顯。');

s = content('模型成績單（測試集 5,445 件）');
const colorOf = k => k.startsWith('M0') ? '9CA3AF' : /^M[12] /.test(k) ? HEX.accent2 : k.startsWith('M3') ? HEX.accent5 : k.startsWith('M5') ? HEX.accent6 : HEX.accent1;
s.addChart(pres.charts.BAR, [{ name: 'MAE（日）', labels: keys.map(k => k.split(' ')[0]), values: keys.map(k => Number(R[k].MAE_days)) }], {
  x: MX, y: 1.35, w: 6.0, h: 4.2, barDir: 'col', chartColors: keys.map(colorOf), showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.0',
  valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, showTitle: true, valAxisMinVal: 0, title: '平均誤差 MAE（日，越低越好）', ...CHART });
s.addChart(pres.charts.BAR, [{ name: '準確率', labels: keys.map(k => k.split(' ')[0]), values: keys.map(k => Number(R[k].ACC) * 100) }], {
  x: 6.73, y: 1.35, w: 6.0, h: 4.2, barDir: 'col', chartColors: keys.map(colorOf), showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.0"%"',
  valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, showTitle: true, title: '刑種準確率（%，越高越好）', valAxisMinVal: 50, ...CHART });
s.addText('灰＝baseline　藍＝線性模型（M1、M2）　綠＝LightGBM（M3）　金＝ANN 集成（M4）　紫＝綜合集成（M5）', { x: MX, y: 5.65, w: CW, h: 0.35, fontSize: 12, color: HEX.accent3, isTextBox: true, margin: 0, fontFace: FONT });
para(s, `**誤差最小：${short(bestM)}（${n2(R[bestM].MAE_days)} 日）**；刑種最準：${short(bestA)}（${pct(R[bestA].ACC)}）。M1～M5 的差距都在 0.5 日、1 個百分點以內。`, MX, 6.1, CW, 0.7, 15);

s = content('「日數準確率」：猜的天數有多接近？');
table(s, ['標準', '算法', '例子'], [['完全相同', '預測天數四捨五入後，和實際天數一模一樣', '實際 20 日 → 要猜 20 日'], ['±10 日或 ±50%', '誤差在 10 日以內，或在實際天數一半以內（取較寬者）', '實際 20 日 → 猜 10～30 日\n實際 120 日 → 猜 60～180 日']], MX, 1.45, CW, [2.4, 5.9, 3.83], 15, 0.6);
plainBox(s, MX, 3.6, 5.9, 3.1, '刑度換成天數後才比較，不管刑種：罰金 5,000 元和拘役 5 日都是 5 日，只要天數相同就算對。\n刑度短的案件給 10 日空間；刑度長的案件給一半的空間，比較公平。');
const tolS = noBase.map(k => [short(k), pct(R[k].DAY_ACC), pct(R[k].DAY_TOL)]);
table(s, ['模型', '完全相同', '±10 日或 ±50%'], [...tolS, ['M6 天數分類', pct(M6r.test), pct(TL['M6 天數分類模型'].tol)]], 6.8, 3.6, 5.93, [2.6, 1.5, 1.83], 13, 0.4);

s = content('猜「平均」和猜「最可能」不一樣');
img(s, 'fig33_day_accuracy.png', MX, 1.3, 8.0, 3.45, '日數準確率');
stat(s, 8.9, 1.35, 3.83, pct(TL['M5 綜合集成'].tol, 0), '迴歸模型在 ±10 日或 ±50% 內（M5）', HEX.accent2);
stat(s, 8.9, 3.0, 3.83, pct(M6r.test, 1), `M6 完全猜中天數（前三猜中 ${pct(M6r.top3, 0)}）`, HEX.accent5);
plainBox(s, MX, 4.95, 5.9, 1.75, '迴歸模型猜的是「平均」，例如 23.7 日；但法官幾乎只判 20、30 日這種整數，所以完全猜中只有約 3%。', 14);
techBox(s, 6.8, 4.95, 5.93, 1.75, [`M6：把「判幾天」當成 ${DY.n_common} 選 1 的分類題`, 'LightGBM 多分類 + PyTorch ANN 分類，機率各占一半平均'], 13);

s = content('為什麼完全猜中天數最多只有兩成多？');
{
  const ex2 = SC.example, dd = ex2.days.slice(0, 10);
  s.addChart(pres.charts.BAR, [{ name: '件數', labels: dd.map(([d]) => `${d}日`), values: dd.map(([, n]) => n) }], {
    x: MX, y: 1.35, w: 6.6, h: 4.0, barDir: 'col', chartColors: [HEX.accent2], showValue: true, dataLabelPosition: 'outEnd', valAxisHidden: true, valGridLine: { style: 'none' },
    showLegend: false, showTitle: true, title: `${ex2.court}地院 ${ex2.n} 件「資料欄位條件相同」的案件，各判幾天`, ...CHART });
  plainBox(s, 7.5, 1.4, 5.23, 3.95, `這 ${ex2.n} 件案子在資料欄位上條件相同：同一個法院、偷 500 元以下、已發還、坦承、簡易程序（金額仍有高低）。\n法官卻判了 ${ex2.days.length} 種不同的天數，最常見的 ${ex2.days[0][0]} 日也只占 ${pct(ex2.days[0][1] / ex2.n, 0)}。`, 14);
  techBox(s, MX, 5.55, CW, 1.15, [`${SC.n_groups} 組條件相同的案件平均：就算每次都猜該組最常見的天數，也只能猜中約 ${pct(SC.top_share, 0)}。M6 的 ${pct(M6r.test)} 已接近這個上限；額外知道承辦法官也只到 ${pct(DY.judge_ceiling_acc)}`], 13);
}

s = content('ANN 在測試集上的預測範例');
const ex6 = testEx.slice(0, 6);
table(s, ['法院', '金額（元）', '累犯', '實際判決', '實際（日）', 'ANN 預測（日）'], ex6.map(r => [r['法院'], r['竊取金額(元)'], r['累犯'], r['實際判決'], r['實際(日)'], r['ANN預測(日)']]), MX, 1.45, CW, [1.8, 1.7, 1.0, 3.6, 1.7, 2.33], 14, 0.45);
stat(s, MX, 4.85, 3.8, pct(ts.within15, 0), '的案件預測誤差在 ±15 日內');
stat(s, MX + 4.02, 4.85, 3.8, `${n1(ts.median_abs)} 日`, '誤差中位數', HEX.accent2);
stat(s, MX + 8.04, 4.85, 4.09, pct(annR.ACC, 0), '刑種準確率', HEX.accent5);

s = content('實際判決 vs 模型預測');
{
  const AV = M.actual_vs_pred;
  img(s, 'fig34_actual_vs_pred.png', MX, 1.3, CW, 4.45, '實際判決與預測');
  bullets(s, ['**灰點**＝每一件實際判決；**黑色虛線**＝實際刑度的中位數；**彩色線**＝模型的預測（左：測試集全部案件，右：條件相近的「標準被告」）',
    `灰點非常分散：同樣偷約 1 千元，實際刑度從 ${n0(AV.test_spread.p10_1k)} 日到 ${n0(AV.test_spread.p90_1k)} 日都很常見；模型抓的是「平均會判多少」`], MX, 5.85, CW, 1.0, 14);
}

s = content('為什麼預測線比實際中位數低一些？');
{
  const AV = M.actual_vs_pred;
  stat(s, MX, 1.45, 3.8, `${n0(AV.test.actual['10000'])} 日`, '約 1 萬元：實際判決的中位數', HEX.accent3);
  stat(s, MX + 4.02, 1.45, 3.8, `${n0(AV.test[D.ann]['10000'])} 日`, '約 1 萬元：ANN 預測的中位數', HEX.accent1);
  stat(s, MX + 8.04, 1.45, 4.09, `${n1(AV.geo['10000'].actual)} → ${n1(AV.geo['10000'].ann)} 日`, '改用「幾何平均」比較：實際 → ANN', HEX.accent5);
  plainBox(s, MX, 3.15, 5.9, 3.55, '模型學的是取 log 之後的平均，換回天數就是「幾何平均」。\n刑度分布右偏，而且法官常判 20、30 日這類整數，所以中位數會比幾何平均高。\n改用同一種平均比較，模型和實際就很接近：模型沒有判錯方向，只是兩種「平均」的定義不同。', 14);
  techBox(s, 6.8, 3.15, 5.93, 3.55, ['幾何平均 = exp(log 值的平均)，一定小於等於一般平均', `約 1 千元：實際幾何平均 ${n1(AV.geo['1000'].actual)} 日、ANN ${n1(AV.geo['1000'].ann)} 日`, '若想知道「一般會判幾天」，實際判決的中位數會比模型預測再高一些'], 14);
}

s = content('線性迴歸 vs 人工神經網路');
img(s, 'fig24_lin_vs_ann.png', MX, 1.3, 7.0, 5.4, '線性迴歸與 ANN');
table(s, ['', '線性迴歸', 'ANN 集成'], [['MAE（日）', n2(C2.mae_lin), n2(C2.mae_ann)], ['刑種準確率', pct(C2.acc_lin), pct(C2.acc_ann)], ['參數量', n0(C2.params_lin), n0(C2.params_ann)], ['可以解釋原因嗎', '容易', '困難']], 7.9, 1.4, 4.83, [1.8, 1.5, 1.53], 14, 0.45);
plainBox(s, 7.9, 3.55, 4.83, 3.15, `ANN 比線性迴歸平均少錯 ${n2(C2.mae_diff)} 日（${ciExcl0 ? '統計上顯著' : '統計上不顯著'}），但兩者的預測非常相似（相關係數 ${n3(C2.r_pred)}）。\n線性迴歸的優點是每個係數都看得懂；ANN 的優點是能自動學到非線性的組合。`, 14);

s = content('差 0.45 日是真的嗎？Bootstrap 與信賴區間');
plainBox(s, MX, 1.45, 5.9, 3.0, '換一批測試案件，差距可能會變。Bootstrap 的做法是：從 5,445 件測試案件中「抽出放回」，重新組成一份新的測試集，算一次差距；重複 2,000 次，看差距的範圍。');
stat(s, 6.8, 1.45, 5.93, `${n2(C2.mae_diff_ci[0])} ～ ${n2(C2.mae_diff_ci[1])} 日`, `線性 MAE − ANN MAE 的 95% 信賴區間（平均 ${n2(C2.mae_diff)} 日）`, HEX.accent2, 1.6);
para(s, ciExcl0 ? '**區間不包含 0** → ANN 比線性迴歸準，這個差距不是運氣造成的；但差距不到 1 日，實際意義不大。' : '**區間包含 0** → 兩者的差距可能只是運氣。', 6.8, 3.3, 5.93, 1.2, 15);
techBox(s, MX, 4.7, CW, 2.0, ['95% 信賴區間：取 2,000 次結果中第 2.5% 到第 97.5% 的範圍', `另以 Wilcoxon 符號等級檢定比較兩模型的逐案誤差：${pfmt(C2.wilcoxon_p)}`, '網頁上的「95% 信賴區間」也用類似方法估計：重抽訓練資料重新訓練 20 次']);

s = content('用過去預測未來：時間外推');
const tsr = M.time_split;
plainBox(s, MX, 1.45, 5.9, 3.1, '前面的測試集是「隨機」抽出的。更嚴格的考法是：只用 2019～2025 年的判決訓練，預測 2026 年的判決，看模型能不能用在「未來」。');
stat(s, 6.8, 1.45, 2.85, `${n1(tsr.MAE_days)} 日`, '預測 2026 年的 MAE', HEX.accent2);
stat(s, 9.88, 1.45, 2.85, pct(tsr.ACC, 0), '2026 年刑種準確率', HEX.accent2);
para(s, `隨機切分時單一 ANN 的 MAE 是 ${n1(M.ann_single.MAE_days)} 日，兩者相近：量刑規律在年度之間大致穩定。`, 6.8, 3.15, 5.93, 1.4, 15);
techBox(s, MX, 4.8, CW, 1.9, [`訓練 ${n0(tsr.n_train)} 筆（2019～2025）、測試 ${n0(tsr.n_test)} 筆（2026 年 1～11 月）`, '使用與隨機切分相同的最佳 ANN 設定，只換資料，避免偷看 2026 年的結果']);

s = content('置換重要度：哪個條件最影響預測？');
img(s, 'fig13_feature_importance.png', MX, 1.35, 7.4, 5.35, '置換重要度');
plainBox(s, 8.3, 1.4, 4.43, 2.9, '把某一欄資料「打亂順序」，讓模型看不到真正的資訊，再看誤差增加多少。誤差增加越多，代表這個條件越重要。', 14);
bullets(s, ['**竊取金額**最重要，遠超過其他條件', '其次：竊盜前科、和解／賠償、審理法院、累犯', '**經濟狀況、無業**幾乎沒有影響', 'ANN 與 LightGBM 的排序一致'], 8.3, 4.5, 4.43, 2.2, 14);

s = content('資訊越細，預測越準嗎？');
{
  const G = L.DG.rows, av = G.filter(r => r.kind === 'available'), lab_ = av.map((r, i) => r.stage.replace('＋', '+').replace('、標的、金額來源', '等'));
  s.addChart(pres.charts.BAR, [{ name: 'MAE', labels: lab_, values: av.map(r => r.MAE_days) }], { x: MX, y: 1.35, w: 6.0, h: 3.6, barDir: 'col', chartColors: [HEX.accent2],
    showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.00', valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, showTitle: true, title: '平均誤差 MAE（日，越低越好）', valAxisMinVal: 0, ...CHART, catAxisLabelFontSize: 10 });
  s.addChart(pres.charts.BAR, [{ name: '刑種準確率', labels: lab_, values: av.map(r => r.ACC * 100) }], { x: 6.73, y: 1.35, w: 6.0, h: 3.6, barDir: 'col', chartColors: [HEX.accent5],
    showValue: true, dataLabelPosition: 'outEnd', dataLabelFormatCode: '0.0"%"', valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, showTitle: true, title: '刑種準確率（%，越高越好）', valAxisMinVal: 50, ...CHART, catAxisLabelFontSize: 10 });
  plainBox(s, MX, 5.1, 5.9, 1.6, `會！但進步越來越小：加入 16 項情狀的進步最大，最後加入 12 項案件細節，誤差只再少 ${n2(av[av.length - 2].MAE_days - av[av.length - 1].MAE_days)} 日。`, 14);
  techBox(s, 6.8, 5.1, 5.93, 1.6, ['同一組 LightGBM 設定、同一份資料切分，每次只多加一層資訊', `對照：額外知道承辦法官，刑種準確率可到 ${pct(G.find(r => r.kind === 'hindsight').ACC)}，但判決前無法得知`], 13);
}

s = content('小心「資料洩漏」：模型偷看答案');
{
  const lk = L.DG.rows.find(r => r.kind === 'leak'), last = L.DG.rows.filter(r => r.kind === 'available').slice(-1)[0];
  stat(s, MX, 1.45, 3.8, pct(last.ACC, 1), '只用預測時拿得到的資訊', HEX.accent2);
  stat(s, MX, 3.1, 3.8, pct(lk.ACC, 1), '再加入判決文字：看起來更準了？', HEX.accent4);
  plainBox(s, 4.65, 1.45, 8.08, 3.1, '把判決文字也交給模型，準確率看起來提高了。但逐字檢查發現，文字裡混有「易科罰金之折算」「易服勞役」這種只有判決出爐後才會寫的句子，還有法官、書記官的姓名。\n這就像考試時偷看到答案：分數變高，但遇到真正的新案件就不管用。', 14);
  techBox(s, MX, 4.8, CW, 1.9, ['資料洩漏（data leakage）：訓練用的資料中含有「預測當下拿不到」或「直接透露答案」的資訊', '檢查方法：找出和預測誤差最相關的字詞，發現多是刑度用語與人名', '處理：判決文字不放進模型；12 項案件細節只從刪除刑度句子後的本文抽取'], 14);
  note(s, '這頁很重要：資料科學最常見的陷阱之一。成績太好時，要先懷疑是不是偷看到了答案。');
}

s = content('為什麼刑種準確率只有六成多？');
stat(s, MX, 1.45, 3.8, pct(R[bestA].ACC, 1), `目前最好的刑種準確率（${short(bestA)}）`, HEX.accent2);
stat(s, MX, 3.1, 3.8, pct(JC.ACC, 1), '若額外知道承辦法官（LightGBM）', HEX.accent4);
stat(s, MX, 4.75, 3.8, `${n1(JC.MAE_days)} 日`, `知道法官後的 MAE（原 ${n1(JC.base_MAE)} 日）`, HEX.accent1);
bullets(s, ['**換模型只能進步 1～2 個百分點**：線性、樹模型、ANN、集成都在 65% 左右', '**瓶頸在資料**：前科的次數、被害人的意見等，判決常以「審酌一切情狀」一語帶過，程式抽不到',
  '**刑種的界線本來就模糊**：拘役 50 日和徒刑 2 個月實際差異不大', `**法官風格**：光是知道承辦法官，準確率就提升 ${n1((JC.ACC - JC.base_ACC) * 100)} 個百分點；但預測未來案件時無法事先知道法官`], 4.8, 1.5, 7.93, 5.2, 15);
note(s, '重點：瓶頸在資料不在模型，用「知道法官」的上限實驗佐證。');

// =====================================================================
// 各法院對比
// =====================================================================
section('各法院對比', '偷同樣金額，各地院判得一樣嗎？');
s = content('第一步：同一個金額區間，直接比較');
img(s, 'fig14_same_amount_heatmap.png', MX, 1.3, 7.8, 5.4, '同金額熱圖');
const spr = Object.entries(E.same_amount_spread);
plainBox(s, 8.6, 1.4, 4.13, 2.6, '把案件依金額分組，同一組裡比較各地院的平均刑度。顏色越深，代表判得越重。', 14);
bullets(s, [`**${nSig}/${kwBins.length}** 個金額區間，各地院差異達統計顯著`, ...spr.slice(1, 3).map(([b, v]) => `${b}：${v.min_court} ${n0(v.min)} 日 vs ${v.max_court} ${n0(v.max)} 日`)], 8.6, 4.2, 4.13, 2.5, 14);
note(s, '統計顯著是用 Kruskal-Wallis 檢定：檢查多個法院的刑度是不是來自同一個分布；p 值小於 0.05 就代表差異不太可能只是巧合。');

s = content('「統計顯著」是什麼意思？');
plainBox(s, MX, 1.45, 5.9, 3.2, '就算各法院判得完全一樣，隨機抽出的案件平均也不會剛好相同。統計檢定就是在問：「這麼大的差距，如果只是巧合，機率有多少？」這個機率叫 p 值。');
card(s, 6.8, 1.45, 2.85, 3.2, 'p < 0.05', '巧合的機率小於 5%，我們說差異「顯著」：很可能是真的有差。', null, 14);
card(s, 9.88, 1.45, 2.85, 3.2, 'p ≥ 0.05', '差距可能只是抽樣的巧合，不能下結論。', null, 14);
techBox(s, MX, 4.9, CW, 1.8, ['**Kruskal-Wallis 檢定**：比較多組資料是否來自同一個分布，不要求資料呈常態分布，適合右偏的刑度', '**F 檢定**：比較「加入法院」前後的迴歸模型，檢查法院變數是否顯著改善解釋力']);

s = content('第二步：控制案件條件後，再比較法院');
img(s, 'fig05_court_effects.png', MX, 1.3, 8.0, 5.4, '法院效果');
plainBox(s, 8.8, 1.4, 3.93, 2.65, '有些法院累犯比較多、金額比較高，直接比較不公平。迴歸模型先「扣掉」案件條件的影響，剩下的才是法院本身的差異。', 13);
stat(s, 8.8, 4.25, 1.85, `${sgn(D.strict.pct)}%`, `${D.strict.court_name}（最重）`, HEX.accent4);
stat(s, 10.88, 4.25, 1.85, `${sgn(D.lenient.pct)}%`, `${D.lenient.court_name}（最輕）`, HEX.accent2);
para(s, `加入法院後 R² ${n3(S.ols_r2_nocourt)} → ${n3(S.ols_r2_court)}（${pfmt(S.anova_court_p)}）`, 8.8, 5.9, 3.93, 0.8, 13);
note(s, '這叫「法院固定效果」：每個法院有一個自己的加減分，數字代表和全國平均比起來重或輕幾 %。');

s = content('第三步：同一個案件，換一個法院審理');
img(s, 'fig15_fixed_amount_by_court.png', MX, 1.3, 6.1, 5.4, '固定金額預測');
img(s, 'fig22_model_same_amount.png', 6.9, 1.35, 5.83, 3.3, 'ANN 標準被告');
plainBox(s, 6.9, 4.8, 5.83, 1.9, `想像同一位被告，分別在每個法院出庭。迴歸模型預測「平均案件」偷 1 萬元：${fxNames[0]} ${n0(fixedPred[fxNames[0]]['10000'])} 日 → ${fxNames[fxNames.length - 1]} ${n0(fixedPred[fxNames[fxNames.length - 1]]['10000'])} 日。`, 14);

s = content('第四步：ANN 反事實模擬');
img(s, 'fig12_court_model_compare.png', MX, 1.3, 8.6, 4.8, '反事實與 Embedding');
plainBox(s, 9.4, 1.4, 3.33, 3.2, `「反事實」就是「如果當初……會怎樣」。把同一批測試案件分別「送到」${L.cf.length} 個法院，讓 ANN 預測，只有法院不同。`, 13);
stat(s, 9.4, 4.8, 3.33, n3(M.r_cf_fe), 'ANN 結果與迴歸法院效果的相關係數', HEX.accent5);
para(s, '兩種完全不同的方法，排出的法院輕重順序幾乎一樣，結論更可信。', MX, 6.25, 8.6, 0.5, 14);

s = content('全國與各區域的趨勢');
img(s, 'fig06_national_trend.png', MX, 1.3, CW, 2.9, '全國趨勢');
img(s, 'fig07_region_trend.png', MX, 4.3, 7.6, 2.45, '區域趨勢');
plainBox(s, 8.5, 4.3, 4.23, 2.4, `判決量逐年增加；控制案件條件後，刑度略為變輕（2025 年約 ${sgn(S.year_table['2025'].adj_pct)}%）。各區域差異顯著（${pfmt(S.kw_region[1])}）。`, 13);

s = content('各地院的量刑風格');
img(s, 'fig08_court_year_heatmap.png', MX, 1.3, 5.6, 5.4, '法院年度熱圖');
img(s, 'fig19_court_style.png', 6.4, 1.3, 6.33, 3.3, '量刑風格');
bullets(s, [`${S.court_year_stability.n_stable}/${S.court_year_stability.n_courts} 個法院「每年都偏輕」或「每年都偏重」，風格很穩定`, '有些法院偏好判罰金，有些偏好判徒刑', '緩刑比例各院差異也很大'], 6.4, 4.8, 6.33, 1.9, 14);

s = content('差異來自法院，還是法官？');
img(s, 'fig20_judge_vs_court.png', MX, 1.3, 7.4, 5.4, '法官差異');
const J = E.judge;
stat(s, 8.3, 1.45, 4.43, `${n3(J.r2_court)} → ${n3(J.r2_judge)}`, '解釋力：只看法院 → 改看法官');
plainBox(s, 8.3, 3.1, 4.43, 3.6, `同一個法院裡，不同法官的判法也不一樣。改用「法官」來解釋，解釋力比只用「法院」高很多。\n承辦 30 件以上的法官共 ${n0(J.n_judges_30)} 位。`, 14);

s = content('法官量刑偏離排行');
img(s, NAMED ? 'fig30_judge_rank_named.png' : 'fig30_judge_rank_anon.png', MX, 1.25, 6.4, 5.45, '法官排行');
const JR = E.judge_rank;
stat(s, 7.3, 1.4, 2.6, `${n0(JR.n_sig_pos)} 位`, '顯著偏重', HEX.accent4);
stat(s, 10.13, 1.4, 2.6, `${n0(JR.n_sig_neg)} 位`, '顯著偏輕', HEX.accent2);
plainBox(s, 7.3, 3.05, 5.43, 2.45, '「經驗貝氏收縮」：只投 3 球全進的人，不一定是神射手。案件少的法官，估計值會往平均拉近，避免因為運氣而被誇大。', 14);
para(s, NAMED ? '統計上的偏離不等於量刑不當；分案方式等未觀察到的因素也可能有影響。' : '法官以「法院－編號」匿名表示。', 7.3, 5.7, 5.43, 1.0, 13);
note(s, `承辦 30 件以上的法官 ${n0(JR.n_judges)} 位，偏離範圍 ${sgn(JR.min_pct)}% ～ ${sgn(JR.max_pct)}%。用可信區間判斷是否顯著。`);

// =====================================================================
// 延伸分析
// =====================================================================
section('延伸分析', '量刑速查、情狀、竊取標的、經濟狀況與緩刑');
s = content('量刑速查：偷多少錢、是不是累犯');
img(s, 'fig16_quick_table.png', MX, 1.3, CW, 4.8, '量刑速查');
const SM = E.small;
para(s, `**偷不到 100 元**（${n0(SM.n)} 件）：不是累犯的人，判有期徒刑只有 ${pct(SM.prison_rate_nonrecid)}；累犯則有 ${pct(SM.prison_rate_recid)}。`, MX, 6.25, CW, 0.5, 15);

s = content('哪些情況讓刑度變重或變輕？');
img(s, 'fig17_factor_effects.png', MX, 1.3, 7.4, 5.4, '情狀因素');
const fxs = Object.values(E.factor_effects).sort((a, b) => b.pct - a.pct);
plainBox(s, 8.3, 1.4, 4.43, 2.3, '數字代表「控制其他條件後，有這個情況的人，刑度高或低多少 %」。', 14);
bullets(s, [...fxs.slice(0, 3).map(f => `**${f.label}**：${sgn(f.pct)}%`), ...fxs.slice(-3).map(f => `**${f.label}**：${sgn(f.pct)}%`)], 8.3, 3.9, 4.43, 2.8, 14);

s = content('偷什麼東西，判得比較重？');
img(s, 'fig18_items.png', MX, 1.3, 8.2, 5.4, '竊取標的');
plainBox(s, 9.0, 1.4, 3.73, 5.3, '偷現金、機車的刑度比較高，主要是因為金額比較大、累犯比例比較高。\n控制金額與前科等條件後，「偷什麼」本身的影響就小很多。', 14);

s = content('經濟狀況：偷同樣金額，刑度有差嗎？');
img(s, 'fig31_econ.png', MX, 1.35, 8.6, 3.2, '經濟狀況與刑度');
const EE = E.econ.effects, ED = E.econ.desc;
table(s, ['經濟狀況', '平均刑度', '累犯比例', '控制條件後'], ['貧困', '勉持', '小康以上'].map(k => [k, n1(ED[k].days) + ' 日', pct(ED[k].recid, 0), k === '小康以上' ? '基準' : `${sgn(EE[k].pct, 1)}%`]), MX, 4.75, 6.4, [1.6, 1.6, 1.6, 1.6], 14, 0.45);
plainBox(s, 7.2, 4.75, 5.53, 1.95, '表面上經濟差的人判得比較重，但那是因為他們前科比較多。控制前科、累犯後，差異幾乎消失：法官並不是依照經濟狀況調整刑度。', 13);

const PB = E.probation, PO = PB.outcomes;
s = content('緩刑 vs 易科罰金：判有期徒刑反而划算？');
img(s, 'fig32_probation.png', MX, 1.3, CW, 3.9, '緩刑與易科罰金');
plainBox(s, MX, 5.35, 5.9, 1.35, '「緩刑」是暫時不執行刑罰，期間不再犯就不用執行。但能不能拿到緩刑，主要看「人」，不是看刑種。', 13);
bullets(s, [`無前科＋已和解：${pct(PB.rate_by_profile['無前科＋已和解'], 0)} 獲緩刑；累犯只有 ${pct(PB.rate_by_profile['累犯'], 1)}`, `控制其他條件後，有期徒刑獲緩刑的「勝算」只有拘役的 ${n2(PB.or_pen_vs_detention['有期徒刑'])} 倍`], 6.8, 5.35, 5.93, 1.4, 13);
note(s, '勝算比（odds ratio）：勝算 = 發生機率 ÷ 不發生機率；勝算比小於 1 代表比較不容易發生。緩刑也不是免費的：常附帶保護管束、法治教育或向公庫支付金額，再犯會被撤銷。');

// =====================================================================
// 線上預測器
// =====================================================================
section('線上量刑預測器', '把訓練好的模型放上網頁，人人都能試');
s = content('線上量刑預測器');
img(s, 'web_screenshot.png', MX, 1.3, 7.4, 5.4, '量刑預測器網頁截圖');
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 8.35, y: 1.3, w: 4.38, h: 5.4, fill: { color: HEX.lt2 }, line: { color: LINE, width: 0.75 }, rectRadius: 0.08 });
s.addImage({ path: path.join(FIG, 'qr_web.png'), x: 9.34, y: 1.5, w: 2.4, h: 2.4, altText: '量刑預測器網址 QR code', objectName: 'qr-web', hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' } });
s.addText('手機掃描，立即試用', { x: 8.5, y: 3.95, w: 4.08, h: 0.35, fontSize: 13, color: HEX.accent3, align: 'center', isTextBox: true, margin: 0, fontFace: FONT });
s.addText([{ text: WEB_URL, options: { hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' } } }], { x: 8.5, y: 4.3, w: 4.08, h: 0.4, fontSize: 14, bold: true, color: HEX.accent2, align: 'center', isTextBox: true, margin: 0, fontFace: FONT });
bullets(s, ['用滑桿調整金額，勾選 16 項情狀與 12 項案件細節', '5 種模型的預測＋95% 信賴區間', '最可能判幾天（M6）', '可疊加實際判決散點比較'], 8.55, 4.85, 4.0, 1.8, 13);
note(s, '現場可以請台下掃 QR code，或直接示範：把金額從 1 千拉到 1 萬、勾選累犯、切換法院，看預測怎麼變。');

s = content('網頁怎麼運作？');
flow(s, [['Python 訓練', '在電腦上訓練好全部模型'], ['匯出參數', '把係數、權重、決策樹存成 JSON 檔'], ['JavaScript 重算', '瀏覽器讀取參數，自己算出預測'], ['逐筆比對', '40 筆測試案件，網頁與 Python 結果相同']], MX, 1.45, CW, 2.2, 13);
plainBox(s, MX, 3.95, 5.9, 2.75, '網頁不需要伺服器：模型的所有參數都放在網頁裡，你在手機上拉動滑桿，計算全部在你的瀏覽器內完成，不會把輸入的資料送出去。');
techBox(s, 6.8, 3.95, 5.93, 2.75, ['線性模型：矩陣乘法；LightGBM：逐棵走訪決策樹；ANN：逐層計算 Linear、BatchNorm、ReLU', '95% 信賴區間：線性模型用公式計算，其他模型用 bootstrap（重抽訓練資料重訓 20 次）估計', '放在 GitHub Pages，免費、公開'], 13);

// =====================================================================
// 結論
// =====================================================================
section('結論', '');
s = content('結論');
card(s, MX, 1.35, 5.95, 2.55, '1. 金額與刑度', `金額加倍，刑度約增加 ${n0(S.amount_double_effect_pct)}%；前科、累犯讓刑度變重最多，和解可以變輕；經濟狀況控制其他條件後幾乎沒有影響。`, null, 15);
card(s, 6.78, 1.35, 5.95, 2.55, '2. 時間趨勢', `判決量逐年增加；控制案件條件後，刑度略為變輕（2025 年約 ${sgn(S.year_table['2025'].adj_pct)}%）；多數法院的輕重風格每年一致。`, null, 15);
card(s, MX, 4.1, 5.95, 2.6, '3. 偷同樣金額，各地院不一樣', `${nSig}/${kwBins.length} 個金額區間差異顯著，控制案件條件後仍然顯著；${D.strict.court_name}較重、${D.lenient.court_name}較輕；法官之間的差異更大。`, null, 15);
card(s, 6.78, 4.1, 5.95, 2.6, '4. 模型預測', `最好的模型平均誤差約 ${n0(R[bestM].MAE_days)} 日、刑種準確率約 ${pct(R[bestA].ACC, 0)}；ANN 比線性迴歸略準。準確率的瓶頸在資料，完全猜中天數的上限約 ${pct(SC.top_share, 0)}（粗估）。`, null, 15);

s = content('研究限制與未來方向');
head(s, '研究限制', MX, 1.4, 5.9);
bullets(s, ['程式抽取資料仍有少量誤差', '只分析單一罪、有寫金額的案件（約三分之一）', '判決沒寫的因素（前科次數、被害人意見）無法控制', '把徒刑換成「日」是簡化的假設', '統計上的相關不等於因果'], MX, 1.9, 5.9, 4.8, 17);
head(s, '未來方向', 6.8, 1.4, 5.93);
bullets(s, ['用中文語言模型（如 BERT）讀懂量刑理由', '納入數罪併罰案件（以每一個罪為單位）', '擴展到加重竊盜、詐欺等罪名', '結合司法院量刑資訊系統做比較'], 6.8, 1.9, 5.93, 4.8, 17);

s = content('名詞小辭典（一）法律與資料');
table(s, ['名詞', '意思'], [
  ['量刑', '法官在法律範圍內，決定實際要判多重'], ['易科罰金', '把短期的拘役或徒刑，改成繳錢（多為每日 1,000 元）'], ['易服勞役', '罰金繳不出來，改用勞動抵償'], ['緩刑', '暫時不執行刑罰；期間不再犯就不用執行'],
  ['累犯', '徒刑執行完畢後 5 年內，又故意犯下可判徒刑的罪'], ['正規表示式', '描述「文字樣子」的搜尋規則'], ['缺失值', '資料表中空白、抽不到的格子'], ['標準化', '把數字換成「比平均高或低幾個標準差」'],
], MX, 1.45, CW, [2.6, 9.53], 15, 0.6);

s = content('名詞小辭典（二）模型與統計');
table(s, ['名詞', '意思'], [
  ['特徵', '模型的輸入欄位，例如金額、是否累犯'], ['MAE', '平均每件猜錯幾天'], ['過度擬合', '模型背答案：練習題很準，新題目不準'], ['梯度下降', '每次往誤差下降最快的方向走一小步'],
  ['超參數', '訓練前由人設定的選項，例如層數、學習率'], ['集成', '多個模型的預測取平均'], ['資料洩漏', '模型在訓練時偷看到答案，成績虛高'], ['p 值', '差距只是巧合的機率；小於 0.05 稱為顯著'], ['信賴區間', '真正數值可能落在的範圍'],
], MX, 1.45, CW, [2.6, 9.53], 15, 0.53);

flushCode();
s = pres.addSlide({ masterName: 'SECTION', sectionTitle: secName });
s.addText('謝謝聆聽', { placeholder: 'title' }); s.addText('Q & A', { placeholder: 'body' });
s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 10.15, y: 4.55, w: 2.45, h: 2.45, fill: { color: 'FFFFFF' }, line: { color: 'FFFFFF' }, rectRadius: 0.08 });
s.addImage({ path: path.join(FIG, 'qr_web.png'), x: 10.27, y: 4.67, w: 2.21, h: 2.21, altText: '量刑預測器網址 QR code', objectName: 'qr-end', hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' } });
s.addText([{ text: '線上量刑預測器　', options: { color: 'FFFFFF' } }, { text: WEB_URL, options: { hyperlink: { url: WEB_URL, tooltip: '開啟量刑預測器' }, color: HEX.accent1 } }],
  { x: 0.9, y: 6.45, w: 9.0, h: 0.45, fontSize: 14, isTextBox: true, margin: 0, fontFace: FONT });

flushCode();
const missing = Object.keys(CODE).filter(t => !usedCode.has(t));
if (missing.length) throw new Error('找不到概念頁標題：' + missing.join('、'));
const out = path.join(L.OUT, `期末報告簡報_竊盜量刑分析_${VER}.pptx`);
// pptxgenjs 會替同一段落中的每段文字各寫一個 <a:pPr>，後面的會以「無項目符號」蓋掉第一個；只保留每段落的第一個 <a:pPr>
async function fixParagraphs(file) {
  const JSZip = require('jszip'); const zip = await JSZip.loadAsync(fs.readFileSync(file));
  for (const name of Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const xml = await zip.file(name).async('string');
    const fixed = xml.replace(/<a:p>([\s\S]*?)<\/a:p>/g, (m, inner) => {
      let seen = false;
      return '<a:p>' + inner.replace(/<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/g, pp => (seen ? '' : (seen = true, pp))) + '</a:p>';
    });
    zip.file(name, fixed);
  }
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
pres.writeFile({ fileName: out }).then(async () => { await fixParagraphs(out); await applyTheme(out, THEME); console.log('wrote', out); });
