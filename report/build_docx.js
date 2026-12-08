// build_docx.js — 產生期末報告 Word 檔
const fs = require('fs');
const path = require('path');
const sizeOf = require('image-size');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, Table, TableRow, TableCell,
  WidthType, ShadingType, LineRuleType, BorderStyle, LevelFormat, PageBreak, Footer, PageNumber, TabStopType, TableLayoutType, VerticalAlign,
} = require('docx');
const L = require('./lib');
const { S, E, M, D, funnel, hp, testEx, quick, n0, n1, n2, n3, pct, sgn, pfmt, FIG } = L;

const TITLE = '臺灣各地方法院普通竊盜罪竊取金額與量刑差異之分析及人工神經網路預測';
const NAMED = process.env.NAMED === '1';
const VER = NAMED ? '實名版' : '匿名版';
const CJK = '微軟正黑體', LAT = 'Calibri', MONO = 'Consolas';
const F = (name = LAT) => ({ ascii: name, hAnsi: name, eastAsia: CJK, cs: name });
const TEXTW = 9356; // A4 內文寬度 (DXA)
const ACCENT = '1F4E79', MUTED = '595959', SHADE = 'EEF4FA', BORDER = 'BFBFBF';

// ---------- 基本元件 ----------
function runs(text, base = {}) {
  // 支援 **粗體** 標記
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map(p => p.startsWith('**') ? new TextRun({ text: p.slice(2, -2), bold: true, font: F(), ...base })
    : new TextRun({ text: p, font: F(), ...base }));
}
const P = (text, opt = {}) => new Paragraph({ children: runs(text, opt.run || {}), spacing: { after: 120, line: 360, lineRule: LineRuleType.AUTO }, alignment: opt.align || AlignmentType.LEFT, ...(opt.para || {}) });
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: t, font: F() })], pageBreakBefore: true });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t, font: F() })] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: t, font: F() })] });
const B = (t, lvl = 0) => new Paragraph({ numbering: { reference: 'bul', level: lvl }, children: runs(t), spacing: { after: 60, line: 340 } });
const N = (t, ref = 'num') => new Paragraph({ numbering: { reference: ref, level: 0 }, children: runs(t), spacing: { after: 60, line: 340 } });
let figNo = 0, tabNo = 0;
function FIGURE(file, caption, wIn = 6.3) {
  const fp = path.join(FIG, file);
  const dim = sizeOf(fs.readFileSync(fp));
  let w = wIn * 96, h = w * dim.height / dim.width;
  if (h > 8.3 * 96) { h = 8.3 * 96; w = h * dim.width / dim.height; }
  figNo++;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60, line: 240, lineRule: LineRuleType.AUTO }, keepNext: true,
      children: [new ImageRun({ type: 'png', data: fs.readFileSync(fp), transformation: { width: Math.round(w), height: Math.round(h) },
        altText: { title: caption, description: caption, name: file } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: `圖 ${figNo}　${caption}`, font: F(), size: 19, color: MUTED })] }),
  ];
}
function TABLE(headers, rows, widths, caption, opt = {}) {
  const total = widths.reduce((a, b) => a + b, 0);
  const ws = widths.map(w => Math.round(w / total * TEXTW));
  ws[ws.length - 1] += TEXTW - ws.reduce((a, b) => a + b, 0);
  const border = { style: BorderStyle.SINGLE, size: 4, color: BORDER };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (t, i, head, rowIdx) => new TableCell({
    width: { size: ws[i], type: WidthType.DXA }, borders, verticalAlign: VerticalAlign.CENTER,
    shading: head ? { type: ShadingType.CLEAR, fill: 'DCE6F0', color: 'auto' } : (rowIdx % 2 ? { type: ShadingType.CLEAR, fill: 'F7F9FC', color: 'auto' } : undefined),
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    children: [new Paragraph({ alignment: (opt.align && opt.align[i]) || (i === 0 ? AlignmentType.LEFT : AlignmentType.CENTER),
      children: runs(String(t), { size: opt.size || 19, bold: head }) })],
  });
  tabNo++;
  const out = [];
  if (caption) out.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 160, after: 80 },
    children: [new TextRun({ text: `表 ${tabNo}　${caption}`, font: F(), size: 19, bold: true, color: ACCENT })] }));
  out.push(new Table({ width: { size: TEXTW, type: WidthType.DXA }, columnWidths: ws, layout: TableLayoutType.FIXED,
    rows: [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true, 0)) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, false, ri)) }))] }));
  out.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
  return out;
}
function CODE(lines) {
  return lines.split('\n').map((l, i, arr) => new Paragraph({
    shading: { type: ShadingType.CLEAR, fill: 'F3F3F3', color: 'auto' }, spacing: { after: 0, line: 260, before: i === 0 ? 80 : 0 },
    indent: { left: 200, right: 200 }, keepLines: true, keepNext: i < arr.length - 1,
    children: [new TextRun({ text: l || ' ', font: { ascii: MONO, hAnsi: MONO, eastAsia: CJK }, size: 17 })],
  })).concat([new Paragraph({ spacing: { after: 100 }, children: [] })]);
}
function NOTE(title, lines) {
  const border = { style: BorderStyle.SINGLE, size: 6, color: 'B4C7E7' };
  return [new Table({ width: { size: TEXTW, type: WidthType.DXA }, columnWidths: [TEXTW], rows: [new TableRow({ children: [new TableCell({
    width: { size: TEXTW, type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill: SHADE, color: 'auto' },
    borders: { top: border, bottom: border, left: border, right: border }, margins: { top: 120, bottom: 120, left: 200, right: 200 },
    children: [new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: title, bold: true, font: F(), color: ACCENT, size: 22 })] }),
      ...lines.map(l => new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 40, line: 320 }, children: runs(l) }))],
  })] })] }), new Paragraph({ spacing: { after: 160 }, children: [] })];
}

// ---------- 常用數字 ----------
const R = D.results;
const linR = R[D.lin], annR = R[D.ann], baseR = R['M0 平均數 baseline'];
const C = M.compare;
const ts = M.test_stats;
const fe = D.courtList;
const big = D.bigCourts;
const sp = E.same_amount_spread;
const fixedPred = E.fixed_amount_pred;
const fxNames = Object.keys(fixedPred);
const fxMin = fxNames[0], fxMax = fxNames[fxNames.length - 1];
const kwBins = Object.entries(E.kw_by_amount_bin);
const nSigBins = kwBins.filter(([, v]) => v.p < 0.05).length;
const yrs = Object.keys(S.year_table).map(Number).sort();
const yt = S.year_table;
const yF = yrs.filter(y => y < 2026); const yL = yF[yF.length - 1];
const CYS = S.court_year_stability;
const fePct = (c) => `${sgn(c.pct)}%`;
const share = S.pen_share;
const shareStr = `拘役 ${pct(share['拘役'])}、罰金 ${pct(share['罰金'])}、有期徒刑 ${pct(share['有期徒刑'])}`;
const qa = JSON.parse(fs.readFileSync(path.join(L.OUT, 'manual_check.json'), 'utf8'));
const rawYears = S.raw_by_year;
const nCourtsData = Object.keys(S.n_by_court).length;
const facEff = E.factor_effects;
const fx = (k) => facEff[k];
const std = M.std_curves; const stdNames = Object.keys(std);
const std1w = stdNames.map(n => [n, std[n]['10000']]).sort((a, b) => a[1] - b[1]);
const std1k = stdNames.map(n => [n, std[n]['1000']]).sort((a, b) => a[1] - b[1]);
const annBetter = Number(annR.MAE_days) < Number(linR.MAE_days);
const ciExcl0 = C.mae_diff_ci[0] > 0 || C.mae_diff_ci[1] < 0;

// ---------- 內容 ----------
const body = [];
const add = (...xs) => xs.forEach(x => Array.isArray(x) ? body.push(...x) : body.push(x));

// 封面
add(new Paragraph({ spacing: { before: 2400 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: '期末專題報告', font: F(), size: 32, color: MUTED })] }));
add(new Paragraph({ spacing: { before: 600, after: 600, line: 520 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: TITLE, font: F(), size: 44, bold: true, color: ACCENT })] }));
add(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: `資料期間：2019 年 1 月至 2026 年 11 月｜原始判決 ${n0(D.nRaw)} 筆｜分析樣本 ${n0(D.nClean)} 筆`, font: F(), size: 22, color: MUTED })] }));
add(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1600 }, children: [new TextRun({ text: '使用工具：Python、NumPy、pandas、statsmodels、scikit-learn、PyTorch', font: F(), size: 22, color: MUTED })] }));
for (const l of ['課程名稱：＿＿＿＿＿＿＿＿＿＿＿＿', '授課教師：＿＿＿＿＿＿＿＿＿＿＿＿', '學　　生：＿＿＿＿＿＿＿＿＿＿＿＿', '學　　號：＿＿＿＿＿＿＿＿＿＿＿＿', '日　　期：2026 年 12 月', `（${VER}）`])
  add(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [new TextRun({ text: l, font: F(), size: 24 })] }));

// 摘要
add(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text: '摘要', font: F() })] }));
add(P(`本研究以司法院法學資料檢索系統公開之判決書為資料來源，下載 2019 年 1 月至 2026 年 11 月全國 22 所地方法院案由為竊盜之刑事判決共 **${n0(D.nRaw)} 筆**，經正規表示式（regex）解析、排除加重竊盜、竊盜未遂、數罪併罰、多名被告及適用修正前舊法之案件後，得到單一被告、單一普通竊盜罪、適用 2019 年修正後刑法第 320 條之分析樣本 **${n0(D.nClean)} 筆**。本研究將刑度統一換算為「日」，並抽取竊取金額、累犯、和解、贓物發還等情狀變數，以統計模型與 PyTorch 人工神經網路（ANN）分析竊取金額與量刑之關係、比較各地方法院在「偷同樣金額」時的量刑差異，並預測個案之刑度與刑種。`));
add(P('主要發現如下：'));
add(B(`**金額與刑度高度相關**：竊取金額中位數為 ${n0(S.amount_median)} 元；金額與刑度之 Spearman 相關係數為 ${n2(S.spearman_amount_sent[0])}。控制其他因素後，金額加倍，刑度約增加 ${n1(S.amount_double_effect_pct)}%。宣告刑以拘役最多（${shareStr}）。`));
add(B(`**偷同樣金額，各地院判得不一樣**：在 ${kwBins.length} 個金額區間中，有 ${nSigBins} 個區間的各院刑度差異達統計顯著（Kruskal-Wallis 檢定，p < 0.05）。以「平均案件」偷 1 萬元為例，預測刑度最低的${fxMin}地院約 ${n0(fixedPred[fxMin]['10000'])} 日，最高的${fxMax}地院約 ${n0(fixedPred[fxMax]['10000'])} 日。`));
add(B(`**控制案件特徵後仍有法院效果**：加入法院變數後迴歸 R² 由 ${n3(S.ols_r2_nocourt)} 提升至 ${n3(S.ols_r2_court)}（F = ${n1(S.anova_court_F)}，${pfmt(S.anova_court_p)}）；在案件數 300 筆以上的法院中，${D.lenient.court_name}地院量刑最輕（${fePct(D.lenient)}），${D.strict.court_name}地院最重（${fePct(D.strict)}）。`));
const RR = D.results, nm = Object.keys(RR).filter(k => !k.startsWith('M0'));
const bestMAE = nm.sort((a, b) => RR[a].MAE_days - RR[b].MAE_days)[0], bestACC = nm.slice().sort((a, b) => RR[b].ACC - RR[a].ACC)[0];
add(B(`**5 個模型預測比較**：在 ${n0(ts.n_test)} 筆測試集上，刑度預測最準的是 ${bestMAE.replace(/^M\d+ /, '')}（MAE ${n2(RR[bestMAE].MAE_days)} 日），刑種分類最準的是 ${bestACC.replace(/^M\d+ /, '')}（${pct(RR[bestACC].ACC)}）。${D.ann.replace(/^M\d+ /, '')} 的 MAE 為 ${n2(annR.MAE_days)} 日，比線性迴歸（${n2(linR.MAE_days)} 日）少 ${n2(C.mae_diff)} 日（95% CI ${n2(C.mae_diff_ci[0])}～${n2(C.mae_diff_ci[1])}，${ciExcl0 ? '差異顯著' : '差異不顯著'}）。若額外知道承辦法官，準確率可升至 ${pct(M.judge_ceiling.ACC)}，顯示預測的瓶頸在於判決書未記載的資訊。以換算日數計，各模型預測誤差在 ±10 日或 ±50% 以內的比例約七成；專門猜確切天數的天數分類模型完全猜中 ${pct(L.DY.acc['M6 天數分類模型'].test)}，接近條件完全相同案件的上限（約 ${pct(L.DY.same_case.top_share, 0)}）。`));
add(B(`**經濟狀況影響很小**：判決記載「小康以上」的被告平均刑度較低，但控制前科、累犯、金額、法院等因素後，貧困與勉持者僅比小康以上者高 ${n1(E.econ.effects['貧困'].pct)}% 與 ${n1(E.econ.effects['勉持'].pct)}%，偷同樣金額時經濟狀況幾乎不影響刑度。`));
add(B(`**前科與累犯是最重要的加重因素**：有竊盜前科者刑度高出約 ${n0(fx('prior_theft').pct)}%、判決提及累犯者高出約 ${n0(fx('recidivist').pct)}%；已和解或賠償者則降低約 ${n0(Math.abs(fx('settled').pct))}%。`));
add(P('**關鍵字**：竊盜罪、量刑、判決書、文字探勘、資料清洗、人工神經網路、PyTorch、法院差異'));

// 目錄
add(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text: '目錄', font: F() })] }));
for (const [t, lv] of [['第一章　報告簡介', 0], ['第二章　報告發想', 0], ['第三章　資料來源', 0], ['第四章　如何清洗：資料前處理', 0], ['第五章　訓練方式', 0],
  ['第六章　預測結果', 0], ['第七章　各法院對比', 0], ['第八章　延伸分析', 0], ['第九章　結論', 0], ['附錄', 0]])
  add(new Paragraph({ spacing: { after: 100 }, indent: { left: lv * 400 }, children: [new TextRun({ text: t, font: F(), size: 24 })] }));
add(P('（各章節之圖表依序編號；所有圖表與數字皆由隨附之 Python 程式自動產生，可完全重現。）', { run: { color: MUTED, size: 20 } }));

// ===== 第一章 =====
add(H1('第一章　報告簡介'));
add(H2('1.1 研究問題'));
add(P('竊盜是臺灣地方法院最常處理的刑事案件之一。刑法第 320 條第 1 項規定普通竊盜罪「處五年以下有期徒刑、拘役或五十萬元以下罰金」，法定刑範圍很大，法官必須依刑法第 57 條所列情狀（犯罪手段、所生損害、犯後態度、品行等）在範圍內裁量。本報告想回答以下四個問題：'));
add(N('竊取金額與宣告刑之間的關係為何？金額越高，刑度增加多少？', 'num1'));
add(N('全國及各區域的竊盜量刑，在 2019～2026 年間有什麼趨勢？', 'num1'));
add(N('**偷同樣金額**，在不同地方法院被判的刑度是否不同？差異有多大？', 'num1'));
add(N('能否以人工神經網路（ANN）根據案件特徵預測刑度與刑種？ANN 與傳統線性迴歸的預測有何差異？', 'num1'));
add(H2('1.2 研究範圍'));
add(TABLE(['項目', '本研究設定'], [
  ['罪名', '刑法第 320 條第 1 項普通竊盜罪（排除第 321 條加重竊盜、竊盜未遂）'],
  ['法院', `全國 22 所地方法院（實際有分析樣本者 ${nCourtsData} 所）`],
  ['期間', '判決日期 2019/01/01～2026/11/30；分析樣本限 2019/05/31 修法生效後且適用新法者'],
  ['審級', '第一審（簡易判決與通常程序判決）'],
  ['單位', '單一被告、單一竊盜罪之判決'],
], [1, 4], '研究範圍', { align: [AlignmentType.LEFT, AlignmentType.LEFT] }));
add(H2('1.3 報告架構'));
add(P('第二章說明研究動機；第三章介紹資料來源與下載方式；**第四章詳述資料清洗流程**；**第五章說明模型的特徵工程與訓練方式**；**第六、七章呈現預測結果與各法院對比**；第八章為延伸分析；第九章為結論與研究限制。'));
add(FIGURE('fig00_pipeline.png', '研究流程總覽'));

// ===== 第二章 =====
add(H1('第二章　報告發想'));
add(H2('2.1 動機'));
add(P('新聞上常看到「偷一顆茶葉蛋被判拘役」「偷幾百元也要坐牢」之類的報導，也有人質疑「同樣的案子，換一個法官就判不一樣」。量刑是否一致，牽涉人民對司法公平的信任。司法院近年也推動「量刑資訊系統」與「量刑趨勢建議」，希望讓量刑更透明、更可預測。'));
add(P('本課程學習了 NumPy 資料處理、資料清洗、預測模型與深度學習（PyTorch 神經網路）。判決書是公開、大量且未經整理的文字資料，正好適合練習「從原始文字到結構化資料，再到模型預測」的完整流程，因此選擇以判決書作為期末專題的資料。'));
add(H2('2.2 為什麼選「普通竊盜罪」'));
add(B('**案件量大**：每年有上萬件普通竊盜判決，足以訓練神經網路並做各法院比較。'));
add(B('**案情相對單純、可量化**：多數判決會寫出被竊財物的價值（新臺幣 X 元），可作為「犯罪所生損害」的數值指標。'));
add(B('**法定刑範圍大**：從罰金、拘役到 5 年以下有期徒刑都有可能，法官裁量空間大，較能觀察到差異。'));
add(H2('2.3 為什麼排除加重竊盜、只看新法'));
add(P('加重竊盜（刑法第 321 條，如侵入住宅、攜帶兇器、結夥三人以上）的法定刑為 6 月以上 5 年以下有期徒刑，**不能判拘役或罰金**，量刑基準與普通竊盜完全不同；若混在一起，金額與刑度的關係會被罪名差異干擾，因此予以排除。'));
add(P('此外，刑法第 320 條於 2019 年 5 月 29 日修正公布（5 月 31 日生效），罰金上限由「銀元 500 元」（依刑法施行法換算為新臺幣 1 萬 5 千元）大幅提高到新臺幣 50 萬元。修法前犯罪的案件，即使在修法後才判決，法院比較新舊法後通常會適用較輕的**舊法**。為避免新舊法混雜使資料模糊，本研究**只保留適用新法的判決**（判斷方式見第四章 4.8 節）。'));

add(H2('2.4 與司法院量刑系統的差異'));
add(P('司法院已建置多套量刑參考工具，其中與本研究最相近的是 2024 年 11 月 27 日開放各界使用的「**事實型量刑資訊系統**」。該系統涵蓋竊盜、詐欺、傷害等十種案類，並以自然語言處理技術標註判決書。以竊盜案件為例，使用者可設定：判決年度（96～115 年）、適用法條（可單獨選刑法第 320 條第 1 項普通竊盜，與未遂、第 321 條加重竊盜區分）、法院（所有地方法院或指定個別地院），以及緩刑、加重減輕、犯罪情節、犯罪動機、前案紀錄、犯後態度、其他情狀等七類量刑因子，系統即呈現符合條件之過往判決的量刑分布。此外，司法院自 2015 年起亦提供竊盜罪及加重竊盜罪的「量刑趨勢建議」。'));
add(P('因此，使用者其實可以在系統中「設定相同條件、切換不同法院」來比較各院量刑。本研究與該系統的資料基礎與量刑因子相近，差別在於分析方式與產出：'));
add(TABLE(['比較面向', '司法院事實型量刑資訊系統', '本研究'], [
  ['定位', '查詢工具：協助個案找到相近判決作為量刑參考', '實證研究：檢驗各地院量刑是否一致，並建立預測模型'],
  ['法院比較方式', '使用者手動設定條件，逐院查詢、自行比對', '一次估計全部地院在「相同案件條件」下的差異，附信賴區間與顯著性檢定'],
  ['條件與樣本數', '條件越多，符合的判決越少，比較越不穩定', '迴歸／ANN 用全部案件共同估計各因素效果，加入多個控制變數也不會切碎樣本'],
  ['竊取金額', '類別式分級，最低一級為「未滿 1 萬元」', '抽取實際金額（元），可區分 1 萬元以下的量刑差異，並估計「金額加倍刑度增加幾 %」'],
  ['新舊法', '以判決年度篩選，無法排除修法後判決但適用舊法者', '依判決全文排除適用修正前第 320 條之判決，只保留新法案件'],
  ['時間趨勢', '可依年度篩選，但不提供趨勢分析', '2019–2026 全國、區域、各院逐年變化'],
  ['預測與驗證', '呈現相近判決的分布', '線性迴歸與 ANN 在獨立測試集評估誤差，並做時間外推測試'],
  ['差異來源', '—', '分析法官 vs 法院的差異（法官匿名化）'],
  ['資料處理', '司法院內部標註，流程不公開', '從原始全文清洗，抽查正確率與程式碼全部公開、可重現'],
], [1.2, 2.8, 3], '本研究與司法院事實型量刑資訊系統之比較', { size: 17, align: [AlignmentType.LEFT, AlignmentType.LEFT, AlignmentType.LEFT] }));
const SB = E.sys_bracket; const fbk = Object.keys(SB.fine_bins);
add(P(`**金額分級的差異特別關鍵。** 系統的「竊盜既遂該次財物之價值」選項最低一級為「未滿 1 萬元」，其上依序為 1～3 萬、3～5 萬、5～10 萬、10～30 萬、30～50 萬、50～100 萬及 100 萬元以上。然而普通竊盜的金額多半很小：依此分級，本研究樣本有 **${pct(SB.below10k)}** 落在「未滿 1 萬元」這一級。在這一級之內，刑度其實仍隨金額明顯變化：偷不到 100 元的刑度中位數為 ${n0(SB.fine_bins[fbk[0]].median)} 日，偷 3 千～1 萬元則為 ${n0(SB.fine_bins[fbk[fbk.length - 1]].median)} 日；判有期徒刑的比例也由 ${pct(SB.fine_bins[fbk[0]].prison)} 升至 ${pct(SB.fine_bins[fbk[fbk.length - 1]].prison)}（Kruskal-Wallis ${pfmt(SB.kw_p)}）。換言之，系統的金額分級適合區分高額竊盜，但對大多數普通竊盜案件而言，「偷 50 元」與「偷 9,000 元」會被歸在同一級；本研究使用實際金額，才能看出這段量刑梯度。`));
add(FIGURE('fig28_sys_bracket.png', '依司法院系統金額分級的樣本分布（左），以及「未滿 1 萬元」內部的刑度差異（右）；30 萬元以上因極端值處理而無樣本'));
add(P('舉例來說，在系統中逐院查詢「普通竊盜、坦承、無前案」時，各院符合條件的判決數可能從數百件到個位數不等，小法院的分布很容易因為樣本太少而不穩定；而且即使條件相同，各院案件的金額分布仍可能不同。本研究以迴歸控制 16 個情狀、經濟狀況與實際金額，並以 ANN 把「同一批案件」送到每一個法院做反事實模擬，能直接回答「同樣的案子換一個法院審理，刑度差多少、差異是否顯著」。'));
add(P('簡言之，司法院系統是「**查個案行情**」的工具，本研究則是「**系統性檢驗各法院量刑一致性**」的實證分析，兩者互補。'));

// ===== 第三章 =====
add(H1('第三章　資料來源'));
add(H2('3.1 資料來源與查詢條件'));
add(P('資料來源為**司法院法學資料檢索系統—裁判書查詢**（judgment.judicial.gov.tw）。該系統公開全國各級法院之裁判書全文。原本也評估使用「司法院資料開放平臺」的批次下載檔，但該平臺無法從本研究的執行環境連線，因此改以程式自動化查詢裁判書系統。查詢條件如下：'));
add(TABLE(['查詢欄位', '設定值', '說明'], [
  ['法院', '22 所地方法院（逐院查詢）', '臺北、士林、新北、宜蘭、基隆、桃園、新竹、苗栗、臺中、彰化、南投、雲林、嘉義、臺南、高雄、橋頭、花蓮、臺東、屏東、澎湖、金門、連江'],
  ['案件類別', '刑事', ''],
  ['裁判期間', '2019/01～2026/11，逐月查詢', '單次查詢最多回傳 500 筆，逐月切分可避免截斷'],
  ['裁判案由', '竊盜', ''],
  ['主文', '犯竊盜罪', '主文寫「犯加重竊盜罪」者不會命中，可先排除大部分加重竊盜'],
], [1.1, 2, 3.4], '裁判書查詢條件', { align: [AlignmentType.LEFT, AlignmentType.LEFT, AlignmentType.LEFT] }));
add(P('實作時發現三個網站與資料庫的問題：（1）澎湖、金門、連江三所離島法院的「主文」欄位完全沒有建立索引，用主文條件查詢一律回傳 0 筆；（2）其他法院也有部分月份的主文未建索引，例如花蓮地院 2020 年 5 月實際有 28 筆竊盜判決，主文條件卻查得 0 筆；（3）查詢結果只有一頁（20 筆以內）時，網頁不會顯示「共 N 筆」。初版程式以「共 N 筆」判斷筆數，因此把所有 20 筆以內的月份誤當成 0 筆，漏抓了 349 個法院月份（離島三院全部、臺東 37 個月、南投 13 個月等）；檢查資料分布時發現「沒有任何一個月份的筆數介於 1～20」這個異常，修正為「無筆數文字時改計算本頁判決連結數」後補抓。因此程式設計為：離島三院一律只用「案由＝竊盜」查詢；其他法院若主文條件查得 0 筆，自動改以案由重查。以案由查詢下載的判決可能包含加重竊盜或其他罪名，留待清洗階段由程式判斷主文後排除。'));
add(H2('3.2 下載程式'));
add(P('裁判書系統是 ASP.NET 網頁表單，查詢需要先取得 __VIEWSTATE 等隱藏欄位，再以 POST 送出查詢條件，取得結果代碼 q 後才能逐頁讀取結果清單（每頁 20 筆）並進入每一份判決書。程式以 Python requests 實作，使用 6 個執行緒平行下載，並加入失敗重試；每個「法院 × 月份」存成一個 JSON 檔，中斷後可續傳。核心邏輯如下：'));
add(CODE(`# src/01_scrape.py（節錄）
data = dict(tokens())                       # __VIEWSTATE 等隱藏欄位
data.update({'jud_court': court, 'jud_sys': 'M',          # M = 刑事
             'dy1': y, 'dm1': m, 'dd1': 1, 'dy2': y, 'dm2': m, 'dd2': last,
             'jud_title': '竊盜', 'jud_jmain': '犯竊盜罪'})
r = session.post(BASE + 'Default_AD.aspx', data=data)
q = re.search(r'qryresultlst\\.aspx\\?ty=JUDBOOK&q=([0-9a-f]+)', r.text).group(1)
lst = get(BASE + 'qryresultlst.aspx', params={'ty': 'JUDBOOK', 'q': q})
mn = re.search(r'共\\s*(\\d+)\\s*筆', lst)
n = int(mn.group(1)) if mn else len(links(lst))  # 只有一頁時不顯示筆數
for p in range(2, pages + 1):                # 逐頁取得每份判決書連結
    links += parse_links(get(..., params={'q': q, 'page': p}))`));
add(H2('3.3 下載結果'));
add(P(`共執行 ${n0(22 * 95)} 次「法院 × 月份」查詢，下載判決書 **${n0(D.nRaw)} 筆**，各年度分布如下表。2026 年僅含 1～11 月，且最後一兩個月可能尚有判決未上網，數量略低屬正常現象。`));
add(TABLE(['年度', ...Object.keys(rawYears)], [['下載判決數', ...Object.values(rawYears).map(n0)]], [1.4, ...Object.keys(rawYears).map(() => 1)], '各年度下載判決數'));
add(FIGURE('fig02_volume_by_year.png', '各年度下載之竊盜判決數與清洗後分析樣本數'));
add(H2('3.4 研究倫理'));
add(B('判決書為司法院依法公開之資料，本研究僅作學術分析之用。'));
add(B(NAMED ? '報告中不呈現任何被告、被害人姓名。本版本（實名版）依使用者需求列出承辦法官姓名；法官為依法公開判決之公務員，但個別法官的統計偏離受分案方式等因素影響，閱讀時請參考第七章的注意事項。' : '報告中不呈現任何被告、被害人姓名；法官僅以匿名代碼呈現，不揭露姓名。'));
add(B('下載時以合理的連線數存取，並在中斷後續傳，避免對系統造成不必要負擔。'));

// ===== 第四章 =====
const PRE = JSON.parse(fs.readFileSync(path.join(L.OUT, 'preprocess.json'), 'utf8'));
const VAL = JSON.parse(fs.readFileSync(path.join(L.OUT, 'system_validation.json'), 'utf8'));
require('./ch4')({ add, H1, H2, H3, P, B, N, CODE, TABLE, FIGURE, NOTE, AlignmentType, S, DG: L.DG, funnel, n0, n1, n2, n3, pct, D, qa, PRE, shareStr, VAL, NAMED });

// ===== 第五、六章 =====
require('./ch56')({ add, H1, H2, H3, P, B, N, CODE, TABLE, FIGURE, NOTE, AlignmentType, S, E, M, D, L, n0, n1, n2, n3, pct, sgn, pfmt });

// ===== 第七章 =====
add(H1('第七章　各法院對比'));
add(P('本章回答本研究最核心的問題：**偷同樣金額，在不同地方法院會不會被判得不一樣？** 直接比較各院平均刑度並不公平，因為各地案件組成不同（例如某院累犯較多、金額較高）。因此本章從簡單到嚴謹，以五種方法比較：（1）同金額區間直接比較、（2）迴歸模型固定金額預測、（3）ANN 標準被告模擬、（4）控制所有特徵的法院固定效果、（5）ANN 反事實模擬與法院 Embedding。'));
const exc = Object.values(S.courts_excluded_small || {});
if (exc.length) add(P(`說明：${exc.map(c => `${c.court_name}地院（${n0(c.n)} 筆）`).join('、')}的分析樣本過少，估計值極不穩定，因此本章的法院間比較只納入分析樣本 100 筆以上的 ${D.courtList.length} 所地方法院；這些案件仍保留在全國層級的分析與模型訓練中。`, { run: { color: MUTED } }));
add(H2('7.1 偷同樣金額：各金額區間內直接比較'));
add(P(`把案件依金額切成 ${kwBins.length} 個區間，在每個區間內比較各地院的平均刑度（下圖，只列案件數 100 筆以上的法院，且格內樣本少於 15 筆者不顯示）。顏色是在**同一欄內**比較，越深代表在該金額下判得越重。`));
add(FIGURE('fig14_same_amount_heatmap.png', '偷同樣金額，各地院的平均刑度（日）'));
add(TABLE(['金額區間', '最輕法院', '平均刑度', '最重法院', '平均刑度', '倍數', 'Kruskal-Wallis'],
  Object.entries(sp).map(([b, v]) => [b, v.min_court, n1(v.min) + ' 日', v.max_court, n1(v.max) + ' 日', n2(v.ratio) + ' 倍', E.kw_by_amount_bin[b] ? pfmt(E.kw_by_amount_bin[b].p) : '—']),
  [1.2, 1, 1, 1, 1, 0.8, 1.3], '各金額區間內，平均刑度最輕與最重的法院'));
add(P(`${nSigBins} 個金額區間的各院差異達統計顯著。即使竊取金額落在同一區間，最重與最輕的法院平均刑度相差可達 ${n2(Math.max(...Object.values(sp).map(v => v.ratio)))} 倍。不過，這種比較仍未控制累犯、和解等因素，所以接下來以模型進一步控制。`));
add(H2('7.2 迴歸模型：同一個「平均案件」只改變金額與法院'));
add(P(`建立含「法院 × log 金額」交互作用的迴歸模型，讓每個法院都有自己的截距與金額斜率，再把其他情狀固定在全體平均值，預測偷 1 千元、1 萬元、5 萬元時各院的刑度（下圖）。偷 1 萬元時，預測刑度最低的是 **${fxMin}地院（${n1(fixedPred[fxMin]['10000'])} 日）**，最高的是 **${fxMax}地院（${n1(fixedPred[fxMax]['10000'])} 日）**。檢定各院金額斜率是否相同：F = ${n2(E.slope_heterogeneity_F)}，${pfmt(E.slope_heterogeneity_p)}${E.slope_heterogeneity_p < 0.05 ? '，表示各院「金額每增加一單位，刑度增加多少」也不一樣。' : '，表示各院的金額斜率差異不顯著，法院差異主要來自整體輕重（截距）而非對金額的敏感度。'}`));
add(FIGURE('fig15_fixed_amount_by_court.png', '迴歸模型預測：同樣的平均案件偷 1 千／1 萬／5 萬元，在各地院的刑度'));
add(H2('7.3 ANN 模擬：同一位標準被告，在各地院會被判多久'));
add(P(`以訓練好的 ANN 集成（M4）模擬一位「標準被告」：非累犯、無前科紀錄、坦承犯行、未和解、贓物未發還、簡易程序、經濟狀況未載明。只改變竊取金額（50 元～10 萬元）與審理法院，觀察預測刑度（下圖）。偷 1 千元時，各院預測從 ${std1k[0][0]}地院的 ${n1(std1k[0][1])} 日到 ${std1k[std1k.length - 1][0]}地院的 ${n1(std1k[std1k.length - 1][1])} 日；偷 1 萬元時，從 ${std1w[0][0]}地院的 ${n1(std1w[0][1])} 日到 ${std1w[std1w.length - 1][0]}地院的 ${n1(std1w[std1w.length - 1][1])} 日。`));
add(FIGURE('fig22_model_same_amount.png', 'ANN 模擬：標準被告在不同金額、不同地院的預測刑度'));
add(H2('7.4 控制所有案件特徵後的法院效果'));
add(P(`以迴歸控制金額（含平方項）、16 個情狀變數、經濟狀況、金額來源與年度，估計各法院的固定效果，並換算成「相對全國平均的刑度差異 %」（下圖右）。加入法院變數使 R² 由 ${n3(S.ols_r2_nocourt)} 提高到 ${n3(S.ols_r2_court)}，F 檢定 F = ${n1(S.anova_court_F)}、${pfmt(S.anova_court_p)}，**法院之間的差異在統計上非常顯著**。對迴歸殘差做 Kruskal-Wallis 檢定也得到相同結論（H = ${n1(S.kw_resid[0])}，${pfmt(S.kw_resid[1])}）。`));
add(FIGURE('fig05_court_effects.png', '各地院平均刑度（左）與控制案件特徵後的法院效果（右）'));
add(TABLE(['法院', '區域', '樣本數', '平均刑度(日)', '有期徒刑比例', '罰金比例', '調整後差異'],
  [...fe].reverse().map(c => [c.court_name + '地院', c.region, n0(c.n), n1(c.raw_mean), pct(c.pct_prison), pct(c.pct_fine), `${sgn(c.pct)}%（${sgn(c.lo)}～${sgn(c.hi)}）`]),
  [1, 0.7, 0.8, 1, 1, 0.9, 1.8], '各地院量刑比較（依調整後差異由重到輕排序）', { size: 17 }));
add(P(`在樣本數 300 筆以上的法院中，控制案件特徵後量刑最重的是 **${D.strict.court_name}地院（${fePct(D.strict)}）**，最輕的是 **${D.lenient.court_name}地院（${fePct(D.lenient)}）**。值得注意的是，「未調整」與「調整後」的排名並不完全一致：有些法院平均刑度高，是因為受理的案件本身金額較高或累犯較多；控制這些因素後，差距會縮小或改變方向。`));
add(H2('7.5 ANN 反事實模擬與法院 Embedding'));
add(P(`另一種用 ANN 比較法院的方式是「反事實模擬」：把測試集的全部案件「假裝」都送到同一個法院，讓 ANN 集成預測平均刑度，重複 ${L.cf.length} 次（每院一次），得到各院的「量刑指數」（全國平均 = 100）。因為每個法院面對的是**完全相同的一批案件**，差異只能來自法院本身。ANN 的量刑指數與 7.4 節迴歸固定效果的相關係數為 **${n3(M.r_cf_fe)}**，兩種完全不同的方法得到一致的排序，提高了結論的可信度。`));
add(FIGURE('fig12_court_model_compare.png', 'ANN 反事實量刑指數（左）與法院 Embedding 的 PCA 投影（右）'));
add(P(`右圖把 ANN 學到的法院 Embedding 向量以 PCA 降到二維。${M.pc1_corr >= 0.5 ? `第一主成分與量刑指數的相關係數絕對值為 ${n3(M.pc1_corr)}，代表 Embedding 的主要方向編碼了「判得輕或重」；位置相近的法院，量刑風格也相近。` : `值得注意的是，第一主成分與量刑指數的相關係數絕對值僅 ${n3(M.pc1_corr)}：Embedding 除了整體輕重之外，也同時編碼了刑種偏好（例如偏好罰金或徒刑）、對金額的敏感度等多面向差異，因此無法用單一軸線概括；法院整體的輕重排序仍以左圖的反事實量刑指數為準。圖中位置相近的法院，代表模型認為其量刑模式相近。`}`));
add(H2('7.6 全國與各區域趨勢'));
add(P(`全國層面（下圖），平均刑度由 ${yrs[0]} 年的 ${n1(yt[yrs[0]].mean)} 日變為 ${yL} 年（最後一個完整年度）的 ${n1(yt[yL].mean)} 日；控制案件特徵後，${yL} 年的刑度約比 ${yrs[0]} 年 ${sgn(yt[yL].adj_pct)}%。有期徒刑比例由 ${pct(yt[yrs[0]].prison)} 變為 ${pct(yt[yL].prison)}。2026 年僅含 1～11 月且尚有判決未上網，數值僅供參考。控制案件特徵後的年度效果（右圖）可排除「案件組成改變」的影響，反映純粹的量刑時間趨勢。`));
add(FIGURE('fig06_national_trend.png', '全國竊盜量刑趨勢'));
const RO = E.region_volume ? S.region_overall : S.region_overall;
add(TABLE(['區域', '樣本數', '平均刑度(日)', '中位數(日)', '調整後差異'], Object.entries(S.region_overall).map(([k, v]) => [k, n0(v.n), n1(v.mean), n1(v.median), `${sgn(v.adj_pct, 1)}%`]),
  [1, 1, 1, 1, 1], '各區域量刑比較'));
add(FIGURE('fig07_region_trend.png', '各區域平均刑度與調整後差異之年度趨勢'));
add(FIGURE('fig08_court_year_heatmap.png', '各地院 × 年度：控制案件特徵後的量刑輕重'));
add(P(`區域之間的差異同樣顯著（殘差 Kruskal-Wallis H = ${n1(S.kw_region[0])}，${pfmt(S.kw_region[1])}）。從熱圖可看出，${CYS.n_stable}/${CYS.n_courts} 所法院在 ${yrs[0]}～${yL} 年每一年的方向都一致：${CYS.stable_neg.join('、')}每年都偏輕，${CYS.stable_pos.join('、')}每年都偏重，顯示這些差異屬於長期的「量刑文化」，而非單一年度的偶然。但也有法院明顯變化：${Object.entries(CYS.rising).map(([k, v]) => `${k}地院由前三年平均 ${sgn(v[0])}% 轉為近三年 ${sgn(v[1])}%`).join('、')}${Object.keys(CYS.falling).length ? '；' + Object.entries(CYS.falling).map(([k, v]) => `${k}地院則由 ${sgn(v[0])}% 降為 ${sgn(v[1])}%`).join('、') : ''}，可能與法官人事異動有關。`));
add(H2('7.7 各法院的量刑風格'));
add(P('除了「判多重」，各院在「判什麼刑」上也有明顯偏好。下圖左以罰金比例為橫軸、有期徒刑比例為縱軸：右下方的法院偏好判罰金（罰金派），左上方的法院偏好判徒刑（徒刑派）。右圖為各院宣告緩刑的比例。'));
add(FIGURE('fig19_court_style.png', '各地院量刑風格：罰金與有期徒刑比例、緩刑比例'));
add(H2('7.8 法院差異 vs 法官差異'));
const J = E.judge;
add(P(`法院之間的差異，究竟是法院整體的風格，還是個別法官造成的？本研究擷取判決末尾的承辦法官${NAMED ? '' : '（以匿名代碼處理）'}，針對承辦 30 件以上的 ${n0(J.n_judges_30)} 位法官（共 ${n0(J.n_cases)} 件）分析。以「控制案件特徵後的殘差」為因變數：只用法院解釋的 R² 為 ${n3(J.r2_court)}，改用法官解釋的 R² 為 ${n3(J.r2_judge)}。法官平均偏離的標準差約為 ${n1(J.judge_sd_pct)}%。`));
add(FIGURE('fig20_judge_vs_court.png', '同一法院內不同法官之間的差異（每點為一位法官）'));
add(P(`上圖顯示，同一法院內不同法官之間的差異${J.r2_judge > J.r2_court * 2 ? '相當大，甚至超過法院之間的差異；也就是說，「遇到哪位法官」對刑度的影響，可能比「在哪個法院」更大' : '與法院之間的差異相近'}。由於簡易案件多由少數法官承辦，此一結果也提醒：法院層級的差異，部分可能來自該院承辦竊盜案件的少數法官之個人風格。`));
add(H2('7.9 法官量刑偏離排行'));
const JR = E.judge_rank;
const jt = L.readCSV(NAMED ? 'judge_table_named.csv' : 'judge_table_anon.csv');
const jlab = (r) => NAMED ? `${r.name || '（未擷取）'}` : `法官 ${r.anon}`;
add(P(`為了進一步了解法官之間的差異，本節對承辦 30 件以上的 ${n0(JR.n_judges)} 位法官，計算其承辦案件在控制金額、16 項情狀、經濟狀況、金額來源與年度後的平均殘差，換算為「相對全國的刑度偏離 %」。由於各法官承辦件數差異很大，件數少的法官平均值容易因少數極端案件而失真，因此採用**經驗貝氏收縮（empirical Bayes shrinkage）**：先估計法官之間的真實變異 τ² 與案件之間的變異 σ²，再把每位法官的平均值乘上可信度權重 τ²／(τ² + σ²／n)。件數越少，估計值越往 0（全國平均）拉近，避免把「樣本少」誤判為「判得特別重或輕」。`));
add(P(`收縮後，法官偏離的標準差約為 ${n1(JR.judge_sd_pct_eb)}%；${n0(JR.n_judges)} 位法官中，有 ${n0(JR.n_sig_pos)} 位顯著偏重、${n0(JR.n_sig_neg)} 位顯著偏輕（95% 可信區間不含 0），偏離範圍介於 ${sgn(JR.min_pct)}% 至 ${sgn(JR.max_pct)}%。下圖列出承辦 50 件以上、偏離最輕與最重的各 15 位法官。`));
add(FIGURE(NAMED ? 'fig30_judge_rank_named.png' : 'fig30_judge_rank_anon.png', '量刑偏離最輕與最重的各 15 位法官（經驗貝氏收縮）'));
const big50 = jt.filter(r => Number(r.n) >= 50);
const sel = [...big50.slice(0, 10), ...big50.slice(-10)];
add(TABLE(['法官', '法院', '承辦件數', '平均刑度(日)', '金額中位數', '累犯比例', '調整後偏離'], sel.map(r => [jlab(r), r.court_name + '地院', n0(r.n), n1(r.mean_days), n0(r.amount_med), pct(r.recid), `${sgn(r.pct)}%（${sgn(r.lo)}～${sgn(r.hi)}）`]),
  [1.2, 1, 0.8, 1, 1, 0.9, 1.9], '量刑偏離最輕（前 10 列）與最重（後 10 列）的法官', { size: 17 }));
add(P('表中可以看到，部分偏離較大的法官，其承辦案件的平均金額或累犯比例本身就較高或較低；調整後偏離已控制這些可觀察的差異。'));
if (NAMED) add(NOTE('閱讀實名資料的注意事項', [
  '本節數字是「控制可觀察案件特徵後」的統計偏離，並非對個別法官量刑妥當性的評價。',
  '法院內部的分案方式（例如專股、簡易庭輪值）、判決書未記載的情狀（前科次數、經濟狀況、被害人意見）都可能造成偏離，本研究無法控制。',
  '欄位由規則式文字抽取，仍有少量誤差；個別法官的估計值應以可信區間理解，區間包含 0 者與全國平均無顯著差異。',
]));
else add(P('（法官以「法院-編號」匿名代碼表示，編號依代碼排序，與姓名無關。）', { run: { color: MUTED, size: 19 } }));

add(NOTE('小結：偷同樣金額，各地院判得一樣重嗎？', [
  `不一樣。在金額相同的情況下，${nSigBins}/${kwBins.length} 個金額區間的各院刑度差異達統計顯著。`,
  `控制金額、累犯、和解、經濟狀況等因素後，法院固定效果仍顯著（${pfmt(S.anova_court_p)}）；${D.strict.court_name}地院比全國平均重約 ${n0(D.strict.pct)}%，${D.lenient.court_name}地院輕約 ${n0(Math.abs(D.lenient.pct))}%。`,
  `迴歸與 ANN 兩種方法得到的法院排序高度一致（r = ${n3(M.r_cf_fe)}）。`,
  '差異多半屬於「同一刑種內的天數差異」，以及罰金／拘役的選擇偏好，而不是極端的輕重落差。',
]));

// ===== 第八章 =====
add(H1('第八章　延伸分析'));
add(H2('8.1 量刑速查：偷多少錢，通常判什麼？'));
add(P('下圖依竊取金額與是否為累犯，整理各刑種的比例與刑度中位數，可作為一般民眾理解普通竊盜量刑的參考。'));
add(FIGURE('fig16_quick_table.png', '量刑速查：竊取金額 × 是否累犯'));
const qrows = quick.map(r => [r.qb, r['身分'], n0(r.n), n0(r.median_days), pct(r.fine), pct(r.detention), pct(r.prison)]);
add(TABLE(['竊取金額', '身分', '件數', '刑度中位數(日)', '罰金', '拘役', '有期徒刑'], qrows, [1.1, 0.9, 0.8, 1.2, 0.8, 0.8, 0.9], '量刑速查表', { size: 18 }));
add(H2('8.2 偷不到 100 元，也會被判有期徒刑嗎？'));
const SM = E.small;
add(P(`竊取金額不到 100 元的案件共 ${n0(SM.n)} 筆（占 ${pct(SM.share_of_all)}），金額中位數僅 ${n0(SM.median_amount)} 元，常見標的為${Object.keys(SM.item_cat).slice(0, 3).join('、')}。這些案件以罰金（${pct(SM.pen_share['罰金'] || 0)}）與拘役（${pct(SM.pen_share['拘役'] || 0)}）為主，判有期徒刑的僅 ${pct(SM.pen_share['有期徒刑'] || 0)}。進一步區分，非累犯被判有期徒刑的比例為 ${pct(SM.prison_rate_nonrecid)}，累犯則為 ${pct(SM.prison_rate_recid)}。新聞中「偷小東西被判刑」的案例，多半是累犯或有多次竊盜前科的被告。`));
add(H2('8.3 哪些情狀讓刑度變重或變輕？'));
add(FIGURE('fig17_factor_effects.png', '各情狀因素對刑度的影響（控制金額、法院、年度）'));
const fxs = Object.values(facEff).sort((a, b) => b.pct - a.pct);
add(P(`上圖為迴歸係數換算成的百分比效果。加重刑度最多的是${fxs.slice(0, 3).map(f => `${f.label}（${sgn(f.pct)}%）`).join('、')}；減輕最多的是${fxs.slice(-3).reverse().map(f => `${f.label}（${sgn(f.pct)}%）`).join('、')}。這些方向大致符合刑法第 57 條的量刑原則：前科素行、犯後態度（和解、賠償）與犯罪所生損害（贓物是否發還）都會反映在刑度上。`));
const EC = E.econ, EE = EC.effects, ED = EC.desc;
add(H2('8.4 經濟狀況：偷同樣金額，刑度有差嗎？'));
add(P(`判決書在量刑理由中常寫「兼衡被告……家庭經濟狀況」，但經濟狀況真的會影響刑度嗎？本研究從判決中抽取經濟狀況（見第四章），分析樣本中${Object.entries(EC.share).map(([k, v]) => `${k} ${pct(v)}`).join('、')}。下圖左為偷同樣金額時，不同經濟狀況被告的平均刑度（未調整）；右圖為控制金額、前科、累犯、和解、法院、年度等因素後，相對「小康以上」的刑度差異。`));
add(FIGURE('fig31_econ.png', '經濟狀況與刑度：同金額比較（左，未調整）與控制其他因素後的效果（右）'));
add(TABLE(['經濟狀況', '件數', '金額中位數', '累犯比例', '竊盜前科', '無業比例', '平均刑度(日)', '調整後差異'], ['貧困', '勉持', '小康以上', '未載明'].map(k => [k, n0(ED[k].n), n0(ED[k].amount), pct(ED[k].recid), pct(ED[k].prior), pct(ED[k].unemp), n1(ED[k].days), k === '小康以上' ? '基準' : `${sgn(EE[k].pct, 1)}%（${sgn(EE[k].lo, 1)}～${sgn(EE[k].hi, 1)}）`]),
  [1, 0.8, 1, 0.9, 0.9, 0.9, 1, 1.8], '各經濟狀況被告的特徵與刑度', { size: 17 }));
add(P(`**未調整時**，經濟狀況「小康以上」的被告平均刑度最低（${n1(ED['小康以上'].days)} 日），貧困者 ${n1(ED['貧困'].days)} 日、勉持者 ${n1(ED['勉持'].days)} 日。但表中可以看到，經濟較差的被告累犯與竊盜前科的比例也較高。**控制這些因素後**，貧困者只比小康以上高 ${n1(EE['貧困'].pct)}%（${EE['貧困'].p < 0.05 ? '顯著' : '不顯著'}），勉持者高 ${n1(EE['勉持'].pct)}%（${EE['勉持'].p < 0.05 ? '顯著' : '不顯著'}）。也就是說，表面上「經濟好的人判得輕」，主要是因為他們較少有前科，而不是法官依經濟狀況調整刑度。`));
add(P(`再檢驗「經濟狀況 × 金額」的交互作用，也就是「經濟差的人偷小錢時，是否特別容易被從輕」：交互作用的 F 檢定 ${pfmt(EC.interaction_p)}，${EC.interaction_p < 0.05 ? '達顯著，各經濟等級的金額斜率不同。' : '不顯著，各經濟等級的「金額 → 刑度」斜率沒有差別。'}以迴歸模型預測同一個平均案件：偷 1,000 元時，貧困、勉持、小康以上分別約 ${['貧困', '勉持', '小康以上'].map(k => n1(EC.pred[k]['1000'])).join('、')} 日；偷 1 萬元時約 ${['貧困', '勉持', '小康以上'].map(k => n1(EC.pred[k]['10000'])).join('、')} 日，差距都在 1～2 日以內。第六章的置換重要度也得到相同結論：打亂經濟狀況後，模型預測幾乎不受影響。`));
add(P('需要注意的是，約三分之二的判決沒有寫明經濟狀況，且經濟狀況多為被告於警詢時「自陳」，未經查證；因此這裡的結論是「判決記載的經濟狀況與刑度關聯很小」，不能直接推論法官完全不考慮經濟因素。'));
const PB = E.probation, PO = PB.outcomes;
add(H2('8.5 緩刑 vs 易科罰金：判有期徒刑反而划算？'));
add(P('有一個常見的疑問：有期徒刑若宣告緩刑，判決當下一毛錢都不用付；拘役雖然比較輕，卻通常要易科罰金（每日 1,000 元）。這樣看來，判有期徒刑好像反而比較划算？下表整理各種判決結果「判決當下要付的錢」與被告特徵：'));
add(TABLE(['判決結果', '件數', '要付的錢（中位數）', '累犯比例', '無前科比例', '已和解比例', '竊取金額中位數'],
  ['罰金', '拘役', '有期徒刑', '罰金＋緩刑', '拘役＋緩刑', '有期徒刑＋緩刑'].map(k => [k, n0(PO[k].n), n0(PO[k].cost) + ' 元', pct(PO[k].recid), pct(PO[k].clean), pct(PO[k].settled), n0(PO[k].amount) + ' 元']),
  [1.4, 0.8, 1.3, 0.9, 0.9, 0.9, 1.1], '各種判決結果要付的錢與被告特徵', { size: 17 }));
add(FIGURE('fig32_probation.png', '判決結果要付的錢（左）、拿到緩刑者的特徵（中）、同樣條件被告在不同刑種下的緩刑比例（右）'));
add(P(`資料顯示「判有期徒刑比較划算」並不成立：`));
add(B(`**緩刑看的是「人」，不是刑種。** 無前科且已和解的被告，有 ${pct(PB.rate_by_profile['無前科＋已和解'])} 拿到緩刑；累犯只有 ${pct(PB.rate_by_profile['累犯'], 1)}（刑法第 74 條規定，5 年內受有期徒刑宣告者不得緩刑）。右圖顯示，同樣條件的被告，不論被判罰金、拘役或有期徒刑，緩刑比例都差不多。`));
add(B(`**有期徒刑反而略難緩刑。** 以邏輯斯迴歸控制金額、前科、累犯、和解、經濟狀況與法院後，被判有期徒刑者拿到緩刑的勝算是被判拘役者的 ${n2(PB.or_pen_vs_detention['有期徒刑'])} 倍。`));
add(B(`**有期徒刑＋緩刑很少見**（${n0(PO['有期徒刑＋緩刑'].n)} 件，只占有期徒刑的 ${pct(PB.rate_by_pen['有期徒刑'])}），主要是竊取金額較高（中位數 ${n0(PO['有期徒刑＋緩刑'].amount)} 元）但無前科又和解的被告。對他們來說，真正的替代結果是「有期徒刑、不緩刑」，要易科約 ${n0(PO['有期徒刑'].cost)} 元，而不是拘役。`));
add(B(`**緩刑不是完全免費**：${pct(PB.conditions['保護管束'])} 附保護管束、${pct(PB.conditions['法治教育'])} 須接受法治教育、${pct(PB.conditions['向公庫支付'])} 須向公庫支付（中位數 ${n0(PB.pay_median)} 元）、${pct(PB.conditions['義務勞務'])} 須提供義務勞務。緩刑期間（2～5 年）再犯而遭撤銷，原宣告刑就要執行；有期徒刑執行完畢後 5 年內再犯，還會構成累犯。`));
add(P(`附帶一提，判決確定就必須入監（有期徒刑超過 6 個月、不得易科罰金且未緩刑）的情形非常少：分析樣本中有期徒刑超過 6 個月者僅 ${n0(PB.prison_over6)} 件。實際入監多半發生在數罪併罰的慣竊，或判決雖准易科罰金、但被告無力繳納的情形，後者無法從判決書觀察。`));
add(H2('8.6 偷什麼東西？'));
const IT = Object.entries(E.item_table).sort((a, b) => b[1].n - a[1].n);
add(FIGURE('fig18_items.png', '各類竊取標的之案件數、金額與調整後刑度差異'));
add(P(`除「其他」類外，最常見的竊取標的是${IT.filter(([k]) => k !== '其他').slice(0, 3).map(([k, v]) => `${k}（${n0(v.n)} 件）`).join('、')}。各類標的的金額差異很大：${IT.sort((a, b) => b[1].amount - a[1].amount).slice(0, 2).map(([k, v]) => `${k}中位數 ${n0(v.amount)} 元`).join('、')}，而${IT.sort((a, b) => a[1].amount - b[1].amount).slice(0, 2).map(([k, v]) => `${k}僅 ${n0(v.amount)} 元`).join('、')}。控制金額與其他因素後，不同標的之間仍有刑度差異（上圖右），可能反映法院對特定類型竊盜（如偷電纜影響公共安全、偷機車影響生計）的評價不同。`));
add(H2('8.7 其他年度趨勢'));
add(FIGURE('fig21_trend_extra.png', '竊取金額、各區域判決量與累犯／和解／緩刑比例之年度變化'));
const ye = E.year_extra; const yk = Object.keys(ye).sort();
const yk2 = yk.filter(y => Number(y) < 2026); const ykL = yk2[yk2.length - 1];
add(P(`竊取金額中位數由 ${yk[0]} 年的 ${n0(ye[yk[0]].amount_median)} 元變為 ${ykL} 年的 ${n0(ye[ykL].amount_median)} 元；判決中論及累犯的比例由 ${pct(ye[yk[0]].recid)} 大幅降為 ${pct(ye[ykL].recid)}。累犯比例的下降不一定代表再犯者變少，較可能與 2022 年最高法院大法庭（110 年度台上大字第 5660 號）要求檢察官須就累犯事實具體主張並指出證明方法有關：檢察官未主張時，法院便不再論以累犯，只在量刑時參酌前科。各區域判決量的變化（中圖）顯示，${yrs[0]} 年以後竊盜判決量整體呈增加趨勢。`));

// ===== 第九章 =====
add(H1('第九章　結論'));
add(H2('9.1 研究問題的回答'));
add(N(`**竊取金額與刑度的關係**：兩者高度正相關，金額加倍時刑度約增加 ${n1(S.amount_double_effect_pct)}%，且金額越高，判有期徒刑的比例越高。但金額並非唯一因素，前科、累犯、和解、贓物發還等情狀同樣重要，其中竊盜前科與累犯的加重效果最大。`, 'num4'));
add(N(`**全國與區域趨勢**：${yrs[0]}～${yL} 年間，竊盜判決量逐年增加；平均刑度由 ${n1(yt[yrs[0]].mean)} 日變為 ${n1(yt[yL].mean)} 日，控制案件特徵後約 ${sgn(yt[yL].adj_pct)}%，整體略為趨輕。各區域之間存在顯著差異；${CYS.n_stable}/${CYS.n_courts} 所法院每年的相對輕重方向一致，但花蓮、桃園等院近年明顯轉重。`, 'num4'));
add(N(`**偷同樣金額，各地院是否判得不同**：是。不論是同金額區間直接比較、迴歸模型、ANN 模擬或法院固定效果，都顯示法院之間存在統計上顯著的差異；${D.strict.court_name}地院相對較重、${D.lenient.court_name}地院相對較輕。不過差異多為同一刑種內數天至數十天的落差，以及罰金／拘役的選擇偏好。`, 'num4'));
add(N(`**ANN 預測與其他模型比較**：比較 5 個模型後，刑度預測最準的是 ${bestMAE.replace(/^M\d+ /, '')}（MAE ${n2(RR[bestMAE].MAE_days)} 日），刑種最準的是 ${bestACC.replace(/^M\d+ /, '')}（${pct(RR[bestACC].ACC)}）。${D.ann.replace(/^M\d+ /, '')} 比線性迴歸少 ${n2(C.mae_diff)} 日誤差（${ciExcl0 ? '顯著' : '不顯著'}），但兩者預測相關係數 ${n3(C.r_pred)}。各模型準確率都在六成多，瓶頸在於判決書未記載的資訊：額外知道承辦法官，準確率即可升至 ${pct(M.judge_ceiling.ACC)}。日數準確率（±10 日或 ±50%）約七成；完全猜中天數最難，天數分類模型 M6 為 ${pct(L.DY.acc['M6 天數分類模型'].test)}，而資料欄位條件相同的案件，法官判的天數本身就不同，上限約 ${pct(L.DY.same_case.top_share, 0)}。`, 'num4'));
add(N(`**緩刑**：緩刑幾乎只給無前科的被告（無前科且已和解者 ${pct(E.probation.rate_by_profile['無前科＋已和解'], 0)} 拿到緩刑），與宣告刑種無關；控制其他因素後，有期徒刑反而略難拿到緩刑，因此「判有期徒刑比較划算」並不成立。`, 'num4'));
add(N(`**經濟狀況**：判決記載的經濟狀況與刑度的關聯很小；控制前科、累犯等因素後，偷同樣金額時，不同經濟狀況的被告刑度相差不到 ${n0(Math.max(Math.abs(E.econ.effects['貧困'].pct), Math.abs(E.econ.effects['勉持'].pct)) + 1)}%。`, 'num4'));
add(H2('9.2 研究限制'));
add(B('**資料抽取誤差**：金額、累犯、和解等變數以規則式文字探勘取得，雖經人工抽查驗證，仍存在誤判；特別是「累犯」可能出現在檢察官主張但法院未採的段落，雖已加入否定語境規則，仍無法完全排除。'));
add(B('**樣本選擇**：只保留單一被告、單一罪且有記載金額的判決，約占原始資料的三分之一。數罪併罰的慣竊案件、未記載價值的機車竊盜等並未納入，結論不一定適用於這些案件。'));
add(B('**未觀察到的因素**：判決書不一定完整記載被告的前科次數、家庭與經濟狀況、犯罪動機等，法院之間的差異有一部分可能來自這些未被控制的案件差異，而不完全是法官的量刑偏好。'));
add(B('**刑度換算的假設**：將罰金依易服勞役標準換算為日數，以及將有期徒刑每月以 30 日計，都是為了建模而做的簡化；三種刑種在實際嚴厲程度上並不完全等價。'));
add(B('**相關不等於因果**：本研究呈現的是法院與刑度的關聯，無法據以斷定某法院「不公平」。'));
add(H2('9.3 未來方向'));
add(B('使用預訓練的中文語言模型（如 BERT）從犯罪事實與量刑理由中萃取規則式抽取遺漏的情狀。'));
add(B('取得前科紀錄的細節（次數、距今時間、罪名），這是目前判決書中最缺乏、但對量刑最重要的資訊。'));
add(B('納入數罪併罰案件，以「每一罪」為單位建模，擴大樣本並涵蓋慣竊。'));
add(B('擴展到加重竊盜、詐欺等其他常見罪名，比較不同罪名的地區差異。'));
add(B('結合司法院量刑資訊系統，檢驗量刑趨勢建議實施前後，各院差異是否縮小。'));

// ===== 附錄 =====
add(H1('附錄'));
add(H2('附錄 A　程式檔案說明'));
add(TABLE(['檔案', '功能', '主要套件'], [
  ['src/00_count.py', '查詢各法院各年度判決筆數（母體估計）', 'requests'],
  ['src/01_scrape.py', '逐院逐月下載判決書全文', 'requests、concurrent.futures'],
  ['src/textnum.py', '國字／阿拉伯數字金額轉換', 're'],
  ['src/02_parse.py', '全文解析：主文、刑度、金額、情狀變數、標的、法官代碼', 're、pandas、multiprocessing'],
  ['src/03_clean.py', '套用排除條件、清洗漏斗、刑度換算', 'NumPy、pandas'],
  ['src/04_analysis.py', '描述統計、法院固定效果、趨勢分析', 'statsmodels、SciPy、matplotlib'],
  ['src/04b_extra.py', '同金額比較、速查表、情狀效果、標的、法官分析', 'statsmodels、SciPy'],
  ['src/05_model.py', 'M1～M5 的訓練與調參（NumPy 線性／交互作用迴歸、LightGBM、PyTorch ANN 集成、綜合集成）', 'NumPy、scikit-learn、LightGBM、PyTorch'],
  ['src/05e_day_model.py', 'M6 天數分類模型、各誤差範圍的日數準確率、相同條件案件的上限分析', 'LightGBM、PyTorch'],
  ['src/05f_detail_gain.py', '逐層加入資訊，比較預測準確率（含資料洩漏對照）', 'LightGBM、scikit-learn'],
  ['src/05b_model_figs.py', '模型比較圖、迴歸 vs ANN、法院反事實模擬、置換重要度、法官上限實驗', 'PyTorch、LightGBM、SciPy'],
  ['src/05c_export_web.py', '匯出網頁版模型參數（JSON）', 'NumPy'],
  ['src/05d_ci.py', '網頁版平均刑度 95% 信賴區間（解析解＋bootstrap）', 'NumPy、LightGBM、PyTorch'],
  ['src/06_diagrams.py', '流程圖與 ANN 架構圖', 'matplotlib'],
  ['src/07_preprocess.py', '前處理說明圖表與統計（含易科罰金、易服勞役）', 'pandas'],
  ['src/09_validate_system.py', '與司法院事實型量刑資訊系統交叉驗證', 'pandas'],
  ['src/10_update_readme.py', '依最新結果更新 README', 'Python'],
  ['run_all.sh', '一鍵重跑：清洗 → 分析 → 模型 → 網頁 → 報告', 'bash'],
  ['docs/index.html', '線上量刑預測器（GitHub Pages）', 'JavaScript'],
  ['report/build_docx.js', '產生本報告 Word 檔', 'docx（Node.js）'],
  ['report/build_pptx.js', '產生簡報 PPT 檔', 'pptxgenjs（Node.js）'],
], [1.6, 3.4, 1.8], '程式檔案說明', { size: 18, align: [AlignmentType.LEFT, AlignmentType.LEFT, AlignmentType.LEFT] }));
add(H2('附錄 B　分析資料欄位'));
add(TABLE(['欄位', '說明'], [
  ['jid', '裁判字號（法院代碼,年度,字別,案號,日期,序號）'], ['court / court_name / region', '法院代碼、名稱、區域（北、中、南、東、離島）'],
  ['date / year', '判決日期、年度'], ['pen_type / pen_class', '宣告刑種類（罰金=0、拘役=1、有期徒刑=2）'],
  ['prison_m / detention_d / fine', '有期徒刑月數、拘役日數、罰金金額'], ['sent_days / log_sent', '統一換算之刑度日數、log(1+日數)'],
  ['amount / log_amount / amount_src', '竊取金額、log10 金額、金額來源（total/items/main_gain）'], ['probation', '是否宣告緩刑'],
  ['recidivist … unemployed', '16 個情狀旗標（見第四章 4.10 節）'], ['prior_exec … drug', '12 個案件細節（見第四章 4.10 節）'], ['econ', '經濟狀況（貧困／勉持／小康以上／未載明）'], ['item_cat', '竊取標的分類（10 類）'], ['judge_id', '承辦法官匿名代碼（SHA-1 雜湊）'],
], [2, 4.5], '分析資料欄位', { size: 18, align: [AlignmentType.LEFT, AlignmentType.LEFT] }));
add(H2('附錄 D　法官量刑偏離一覽（承辦 30 件以上）'));
add(P(`依調整後偏離由輕到重排序，共 ${n0(jt.length)} 位法官。偏離經經驗貝氏收縮，括號內為 95% 可信區間。${NAMED ? '' : '法官以匿名代碼表示。'}`, { run: { size: 20 } }));
add(TABLE(['#', '法官', '法院', '件數', '平均刑度(日)', '調整後偏離'], jt.map((r, i) => [i + 1, jlab(r), r.court_name, n0(r.n), n1(r.mean_days), `${sgn(r.pct)}%（${sgn(r.lo)}～${sgn(r.hi)}）`]),
  [0.5, 1.3, 0.9, 0.7, 1, 2], '法官量刑偏離一覽', { size: 15 }));
add(H2('附錄 C　參考資料'));
for (const r of ['司法院法學資料檢索系統—裁判書查詢，https://judgment.judicial.gov.tw/', '中華民國刑法第 2 條、第 47 條、第 57 條、第 320 條、第 321 條（全國法規資料庫）',
  '刑法第 320 條修正條文（2019 年 5 月 29 日總統令修正公布）', '司法院釋字第 775 號解釋（累犯加重）', '司法院刑事量刑專區（量刑資訊系統、事實型量刑資訊系統、量刑趨勢建議），https://www.judicial.gov.tw/tw/cp-83-57186-1ef46-1.html',
  '司法院事實型量刑資訊系統，https://intellisen.judicial.gov.tw/',
  'Paszke, A. et al. (2019). PyTorch: An Imperative Style, High-Performance Deep Learning Library. NeurIPS.',
  'Harris, C. R. et al. (2020). Array programming with NumPy. Nature, 585, 357–362.', 'Seabold, S. & Perktold, J. (2010). statsmodels: Econometric and statistical modeling with Python.'])
  add(B(r));

// ---------- 文件 ----------
const doc = new Document({
  creator: '期末專題', title: TITLE, description: TITLE,
  styles: {
    default: { document: { run: { font: F(), size: 22 }, paragraph: { spacing: { line: 300, lineRule: LineRuleType.AUTO } } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: F(), size: 34, bold: true, color: ACCENT }, paragraph: { spacing: { before: 120, after: 240 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: F(), size: 27, bold: true, color: ACCENT }, paragraph: { spacing: { before: 300, after: 140 }, keepNext: true, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: F(), size: 23, bold: true, color: '333333' }, paragraph: { spacing: { before: 200, after: 100 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: { config: [
    { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 480, hanging: 280 } } } },
      { level: 1, format: LevelFormat.BULLET, text: '–', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 900, hanging: 280 } } } }] },
    ...['num', 'num1', 'num2', 'num3', 'num4'].map(r => ({ reference: r, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 480, hanging: 360 } } } }] })),
  ] },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1300, left: 1275, right: 1275 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: F(), size: 18, color: MUTED })] })] }) },
    children: body,
  }],
});
const out = path.join(L.ROOT, 'output', `期末報告_竊盜量刑分析_${VER}.docx`);
Packer.toBuffer(doc).then(buf => { fs.writeFileSync(out, buf); console.log('wrote', out, figNo, 'figures', tabNo, 'tables'); });
