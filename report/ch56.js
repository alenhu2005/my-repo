// 第五章 訓練方式、第六章 預測結果（由 build_docx.js 載入）
module.exports = function chapter56(ctx) {
  const { add, H1, H2, H3, P, B, N, CODE, TABLE, FIGURE, NOTE, AlignmentType, S, E, M, D, L, n0, n1, n2, n3, pct, sgn, pfmt } = ctx;
  const AL = AlignmentType.LEFT, AR = AlignmentType.RIGHT;
  const R = D.results, C = M.compare, ts = M.test_stats, HP = D.bestHP;
  const linR = R[D.lin], annR = R[D.ann], baseR = R['M0 平均數 baseline'];
  const names = Object.keys(R);
  const byMAE = names.filter(k => !k.startsWith('M0')).sort((a, b) => R[a].MAE_days - R[b].MAE_days);
  const byACC = names.filter(k => !k.startsWith('M0')).sort((a, b) => R[b].ACC - R[a].ACC);
  const short = (k) => k.replace(/^M\d+ /, '');
  const JC = M.judge_ceiling, LGB = M.lgb_hp;
  const ciExcl0 = C.mae_diff_ci[0] > 0 || C.mae_diff_ci[1] < 0;

  // ===== 第五章 =====
  add(H1('第五章　訓練方式'));
  add(H2('5.1 預測任務定義'));
  add(P('本研究同時處理兩個預測任務：'));
  add(B('**迴歸任務**：預測刑度 y = log(1 + 刑度日數)。評估時再轉回「日」計算 MAE（平均絕對誤差）。'));
  add(B('**分類任務**：預測宣告刑種類（罰金／拘役／有期徒刑，3 類）。評估指標為準確率與 macro-F1。'));
  add(P('ANN 以「多任務學習」讓兩個任務共用同一組隱藏層，其他模型則分別訓練一個迴歸模型與一個分類模型。'));
  add(H2('5.2 特徵工程（NumPy）'));
  add(P('**預測模型不使用判決年度。** 預測的對象是未來的案件，若把年度當成特徵，模型只能記住「過去某一年的平均水準」，無法外推到未來；因此預測模型以 2019–2026 年整體資料學習量刑規律（第七章描述過去趨勢的統計分析仍保留年度）。模型輸入如下：'));
  add(TABLE(['特徵類型', '內容', '維度', '處理方式'], [
    ['竊取金額', 'log10(金額)、log10(金額)²', '2', '取 log 後 z-score 標準化；平方項讓線性模型也能表達非線性'],
    ['情狀旗標', '累犯、前科、和解、發還、坦承、無業等', '16', '0/1 後標準化'],
    ['金額來源', '總額／逐項／主文犯罪所得', '3', 'one-hot，讓模型知道金額可信度不同'],
    ['經濟狀況', '貧困／勉持／小康以上／未載明', '4', 'one-hot'],
    ['竊取標的', '汽機車、自行車、現金、手機等 10 類', '10', 'one-hot'],
    ['審理法院', '22 所地方法院', '1（索引）', '線性與樹模型用 one-hot；ANN 用 Embedding 層'],
    ['犯罪事實文字', '前 600 字之中文字元 bigram', '≈131,072 桶', '僅 M10 使用：雜湊技巧＋EmbeddingBag'],
  ], [1.1, 2.6, 1, 2.6], '模型輸入特徵', { size: 18, align: [AL, AL, AlignmentType.CENTER, AL] }));
  add(P('標準化只用**訓練集**的平均數與標準差計算，再套用到驗證集與測試集，避免測試資料的資訊洩漏到訓練過程。'));
  add(CODE(`z  = (log10(金額) - mean) / std
X  = np.column_stack([z, z**2] + 情狀旗標(16) + 金額來源(3) + 經濟狀況(4) + 竊取標的(10))   # 30 維
mu, sd = X[train].mean(0), X[train].std(0) + 1e-6      # 只用訓練集
Xs = (X - mu) / sd`));
  add(H2('5.3 資料切分：訓練集、驗證集、測試集'));
  add(P(`依固定亂數種子（seed = 42）將資料隨機切成三份：**訓練集 70%（${n0(M.split.train)} 筆）**用來更新模型參數、**驗證集 15%（${n0(M.split.val)} 筆）**用來挑選超參數、決定何時停止訓練以及挑選集成成員、**測試集 15%（${n0(M.split.test)} 筆）**只在最後評估一次。所有模型使用完全相同的切分，結果可以直接比較。`));
  add(P(`另外做一組**時間外推測試**：以 2019～2025 年判決（${n0(M.split.time_train)} 筆）訓練，預測 2026 年判決（${n0(M.split.time_test)} 筆），檢驗模型能否推廣到「未來」的案件。`));
  add(H2('5.4 比較的模型'));
  add(P('為了找出最好的預測方法，並了解 ANN 是否真的優於傳統方法，本研究共比較 12 個模型（含 baseline），涵蓋線性模型、近鄰法、樹模型、神經網路與集成：'));
  add(TABLE(['模型', '類型', '說明'], [
    ['M0 平均數 baseline', '基準', '迴歸一律預測訓練集平均，分類一律預測最多的類別'],
    ['M1／M2 線性迴歸', '線性（NumPy 手刻）', '正規方程式 β = (XᵀX + λI)⁻¹Xᵀy；M2 加入法院 one-hot；刑種以手刻 softmax 迴歸（梯度下降）'],
    ['M3 交互作用迴歸', '線性＋交互項', `加入金額 × 情狀、情狀 × 情狀、金額 × 法院等交互項（共 ${n0(R['M3 交互作用迴歸'].n_features)} 個特徵），以 Ridge 正則化（λ = ${M.inter_lambda}）`],
    ['M4 k 近鄰（k-NN）', '近鄰法', `找特徵最相似的 k = ${M.knn_k} 件判決，取刑度平均與刑種比例`],
    ['M5 隨機森林', '樹模型', '60 棵決策樹（每棵最多 512 個葉節點）的平均'],
    ['M6 梯度提升樹', '樹模型', 'scikit-learn HistGradientBoosting'],
    ['M7 LightGBM', '樹模型（調參）', '隨機搜尋 16 組超參數，驗證集 early stopping'],
    ['M8 ANN', 'PyTorch（調參）', '隨機搜尋 24 組超參數後的最佳單一模型'],
    ['M9 ANN 集成', 'PyTorch × 5', '最佳設定以 5 個不同亂數種子訓練，預測取平均'],
    ['M10 ANN＋文字', 'PyTorch', 'M8 再加入犯罪事實文字（僅報告使用，網頁版無法輸入全文）'],
    ['M11 綜合集成', '集成', `驗證集表現最好的 3 個模型平均：${M.ens_members.map(short).join('、')}`],
  ], [1.6, 1.3, 4], '比較的 12 個模型', { size: 17, align: [AL, AL, AL] }));
  add(CODE(`def np_ols(A, y, lam=1e-3):                        # NumPy 閉式解（M1／M2／M3）
    A1 = np.column_stack([np.ones(len(A)), A])
    return np.linalg.solve(A1.T @ A1 + lam*np.eye(A1.shape[1]), A1.T @ y)

def softmax_gd(A, y, epochs=400, lr=0.5):          # NumPy 手刻多元邏輯斯迴歸
    W = np.zeros((A.shape[1] + 1, 3)); Y = np.eye(3)[y]
    for _ in range(epochs):
        W -= lr * (A1.T @ (softmax(A1 @ W) - Y) / len(A1) + 1e-4 * W)`));
  add(H2('5.5 ANN 模型架構'));
  add(P('ANN（SentencingNet）以 PyTorch 實作，架構如下圖。案件特徵與法院 Embedding 串接後通過共享隱藏層，再分成刑度與刑種兩個輸出頭：'));
  add(FIGURE('fig00_ann_arch.png', 'ANN（SentencingNet）架構圖'));
  add(B('**法院 Embedding**：把每個法院對應到一個可學習向量，讓量刑風格相近的法院在向量空間中彼此靠近。'));
  add(B('**文字 EmbeddingBag**（僅 M10）：犯罪事實的中文字元 bigram 雜湊到 131,072 個桶，取向量平均作為整段文字的表示。'));
  add(B('**隱藏層**：Linear → BatchNorm → ReLU → Dropout。BatchNorm 穩定訓練，Dropout 減少過度擬合。'));
  add(B('**集成（M9）**：同一組最佳超參數，用 5 個不同亂數種子各訓練一次，預測取平均。不同種子的模型會犯不同的隨機錯誤，平均後通常更穩定。'));
  add(CODE(`class SentencingNet(nn.Module):
    def __init__(self, n_feat, n_court, d_court=8, hidden=(256, 128), p=0.4, use_text=False):
        ...
        for h in hidden:
            layers += [nn.Linear(d_in, h), nn.BatchNorm1d(h), nn.ReLU(), nn.Dropout(p)]; d_in = h
        self.head_reg = nn.Linear(d_in, 1)      # 刑度
        self.head_cls = nn.Linear(d_in, 3)      # 刑種
    def forward(self, x, c):
        h = self.trunk(torch.cat([x, self.court_emb(c)], 1))
        return self.head_reg(h).squeeze(1), self.head_cls(h)`));
  add(H2('5.6 ANN 超參數搜尋與訓練設定'));
  add(P(`ANN 的表現很依賴超參數，因此以**隨機搜尋**（random search）在 7 個維度上抽樣 ${M.n_hp} 組設定：隱藏層結構（128-64／256-128／256-128-64／512-256／512-256-128）、Dropout（0.1～0.4）、學習率（0.001／0.002／0.003）、weight decay（1e-5／1e-4／1e-3）、法院 Embedding 維度（4／8／16）、batch size（256／512）、分類損失權重 λ（0.5／1.0）。每組只用訓練集訓練、以驗證集 loss 評分，**測試集完全不參與**。前 8 名如下：`));
  add(TABLE(['#', '隱藏層', 'Dropout', '學習率', 'Weight decay', 'Emb', 'Batch', 'λ', '驗證 MAE', '驗證準確率'],
    M.hp_top.map((r, i) => [i + 1, r.hidden, r.dropout, r.lr, r.wd, r.d_court, r.batch, r.lam, n2(r.val_MAE_days), pct(r.val_ACC)]),
    [0.4, 1.2, 0.8, 0.8, 1, 0.6, 0.7, 0.5, 0.9, 1], 'ANN 隨機搜尋結果（依驗證 loss 排序，前 8 名）', { size: 16 }));
  add(TABLE(['設定', '數值'], [
    ['損失函數', `MSE + ${HP.lam} × CrossEntropy（刑度與刑種同時學習）`], ['隱藏層', HP.hidden.join('-')], ['Dropout', String(HP.dropout)],
    ['優化器', `AdamW，學習率 ${HP.lr}，weight decay ${HP.wd}`], ['Batch size', String(HP.batch)], ['法院 Embedding 維度', String(HP.d_court)],
    ['學習率調整', 'ReduceLROnPlateau（驗證 loss 3 個 epoch 未改善即減半）'], ['Early stopping', '驗證 loss 連續 10 個 epoch 未改善即停止並還原最佳權重'],
  ], [1.6, 5], '最佳 ANN 設定', { align: [AL, AL] }));
  add(FIGURE('fig10_training_curves.png', 'ANN 訓練曲線'));
  add(H2('5.7 LightGBM 超參數搜尋'));
  add(P(`LightGBM 同樣以隨機搜尋挑選 16 組設定（葉節點數、學習率、每葉最少樣本、特徵與樣本抽樣比例、L2 正則化），每組以驗證集 early stopping 決定樹的數量。最佳設定為：葉節點 ${LGB.num_leaves}、學習率 ${LGB.learning_rate}、每葉最少 ${LGB.min_child_samples} 筆、特徵抽樣 ${LGB.feature_fraction}、樣本抽樣 ${LGB.bagging_fraction}、L2 = ${LGB.lambda_l2}，共 ${LGB.rounds} 棵樹。`));
  add(P(`其他模型的超參數也都以驗證集選擇：k-NN 的 k（10～150）、隨機森林的每葉最少樣本（5／15／40）、交互作用迴歸的 Ridge 係數 λ（1～1000）與分類器正則化強度。`));

  // ===== 第六章 =====
  add(H1('第六章　預測結果'));
  add(H2('6.1 竊取金額與刑度的關係'));
  add(P(`在建模之前，先觀察金額與刑度的原始關係（下圖）。金額越高，判有期徒刑的比例越高：竊取金額不到 100 元的案件，有期徒刑只占 ${pct(S.pen_share_by_amount['有期徒刑']['<100'])}；10 萬元以上則達 ${pct(S.pen_share_by_amount['有期徒刑']['≥10萬'])}。刑度中位數也從 ${n0(S.sent_median_by_amount['<100'])} 日一路增加到 ${n0(S.sent_median_by_amount['≥10萬'])} 日。`));
  add(FIGURE('fig04_amount_vs_sentence.png', '竊取金額與刑種比例、刑度之關係'));
  add(P(`控制累犯、和解、經濟狀況、法院、年度等因素後的迴歸估計顯示：在中位數金額附近，**金額加倍，刑度約增加 ${n1(S.amount_double_effect_pct)}%**；金額增加 10 倍，刑度約增加 ${n0(E.amount_10x_pct)}%。金額的影響是「遞減」的：從 100 元增加到 1,000 元的影響，大於從 1 萬元增加到 10 萬元。`));
  add(H2('6.2 測試集模型比較'));
  add(TABLE(['模型', 'MAE（日）', 'R²（log）', '刑種準確率', 'macro-F1', '日數準確率（四捨五入）', '日數準確率（對齊常見刑度）'],
    names.map(k => [k, n2(R[k].MAE_days), n3(R[k].R2_log), pct(R[k].ACC), n3(R[k].F1_macro), pct(R[k].DAY_ACC), pct(R[k].DAY_ACC_SNAP)]),
    [2.6, 0.9, 0.9, 1, 0.9, 1.2, 1.3], `測試集（n = ${n0(ts.n_test)}）上各模型之表現`, { size: 16 }));
  const DI = M.day_info, bySnap = names.filter(k => !k.startsWith('M0')).sort((a, b) => R[b].DAY_ACC_SNAP - R[a].DAY_ACC_SNAP);
  add(P(`**日數準確率**：除了刑種，另外檢查模型能否「猜中天數」。刑度換算成日數後，罰金 5,000 元與拘役 5 日都是 5 日，因此只要日數相同就算對，不論刑種。採兩種算法：（1）**四捨五入**：預測日數四捨五入成整數後與實際相同；（2）**對齊常見刑度**：實際判決集中在少數固定刑度（測試集中最常見的是 ${DI.top_values.slice(0, 6).map(([k]) => `${k} 日`).join('、')}），把預測值對齊到訓練集中出現 30 次以上、最接近的 ${DI.n_common} 種刑度後再比對；測試集中 ${pct(DI.share_on_common)} 的實際刑度落在這些常見值上。`));
  add(P(`四捨五入後完全命中的比例各模型只有 ${pct(Math.min(...names.filter(k => !k.startsWith('M0')).map(k => R[k].DAY_ACC)))}～${pct(Math.max(...names.map(k => R[k].DAY_ACC)))}，因為預測值是連續的（例如 17.6 日），實際判決卻是 15、20、30 日這類整數格；對齊常見刑度後，命中率最高的是 ${bySnap[0]}（${pct(R[bySnap[0]].DAY_ACC_SNAP)}）。這個指標比刑種準確率嚴格得多：同樣判拘役，20 日與 30 日在刑種上都算對，在日數上則算錯。`));
  add(FIGURE('fig09_model_compare.png', '測試集模型比較'));
  add(P(`所有模型都遠優於平均數 baseline（MAE ${n1(baseR.MAE_days)} 日、準確率 ${pct(baseR.ACC)}）。**刑度預測最準的是 ${byMAE[0]}（MAE ${n2(R[byMAE[0]].MAE_days)} 日）**，其次為 ${byMAE[1]}（${n2(R[byMAE[1]].MAE_days)} 日）與 ${byMAE[2]}（${n2(R[byMAE[2]].MAE_days)} 日）；**刑種分類最準的是 ${byACC[0]}（${pct(R[byACC[0]].ACC)}）**，因為它能從犯罪事實原文讀到規則抽取不到的資訊。`));
  add(B(`**線性 vs 非線性**：加入交互作用項的 M3（${n2(R['M3 交互作用迴歸'].MAE_days)} 日）比一般線性迴歸 M2（${n2(R['M2 線性迴歸（含法院）'].MAE_days)} 日）好，說明「金額 × 情狀」的交互作用確實存在。`));
  add(B(`**樹模型**：經過調參的 LightGBM 是單一模型中誤差最小的；隨機森林為了能放進網頁而限制了樹的大小，表現略遜。`));
  add(B(`**k-NN 最弱**（${n2(R['M4 k 近鄰（k-NN）'].MAE_days)} 日）：二元特徵很多時，「距離」難以反映案件的實質相似度。`));
  add(B(`**ANN 集成**（${n2(R['M9 ANN 集成（5 個模型）'].MAE_days)} 日）比單一 ANN（${n2(R['M8 ANN（調參）'].MAE_days)} 日）更準，驗證了集成可以降低隨機誤差。不含法院資訊的 ANN 測試集 MAE 為 ${n2(M.ann_nocourt.MAE_days)} 日、準確率 ${pct(M.ann_nocourt.ACC)}，加入法院後改善，代表法院資訊對預測有幫助。`));
  add(H2('6.3 ANN 集成在測試集上的預測'));
  add(P(`以 ${D.ann} 為代表：測試集中 **${pct(ts.within7)} 的案件預測誤差在 ±7 日內、${pct(ts.within15)} 在 ±15 日內、${pct(ts.within30)} 在 ±30 日內**；誤差中位數為 ${n1(ts.median_abs)} 日。依實際刑種看，罰金案件 MAE ${n1(ts.by_type_mae['罰金'])} 日、拘役 ${n1(ts.by_type_mae['拘役'])} 日、有期徒刑 ${n1(ts.by_type_mae['有期徒刑'])} 日：刑度越重，絕對誤差越大。`));
  add(FIGURE('fig23_test_error.png', 'ANN 集成測試集誤差分布與各金額區間誤差'));
  add(P('下表是從測試集隨機抽出的 12 筆案件，對照實際判決與 ANN 集成的預測：'));
  add(TABLE(['法院', '金額(元)', '標的', '累犯', '經濟', '實際判決', '實際(日)', 'ANN預測(日)', '預測刑種'],
    L.testEx.map(r => [r['法院'], r['竊取金額(元)'], r['標的'], r['累犯'], r['經濟'], r['實際判決'], r['實際(日)'], r['ANN預測(日)'], r['ANN預測刑種']]),
    [1.1, 1, 1.3, 0.6, 0.9, 1.5, 0.8, 1, 1], '測試集預測範例（隨機 12 筆）', { size: 16 }));
  add(FIGURE('fig11_pred_vs_actual.png', `最佳模型（${M.best}）之預測 vs 實際刑度，以及刑種分類混淆矩陣`));
  add(H2('6.4 線性迴歸與 ANN 的預測差異'));
  add(P(`本節比較 **${D.lin}** 與 **${D.ann}** 在同一個測試集上的預測。兩者使用相同的特徵與法院資訊，差別在於線性迴歸假設各特徵的影響是「相加」且固定的，而 ANN 可以學習非線性關係與特徵之間的交互作用。`));
  add(TABLE(['比較項目', '線性迴歸', 'ANN 集成', '說明'], [
    ['刑度 MAE（日）', n2(C.mae_lin), n2(C.mae_ann), '越低越好'], ['R²（log 刑度）', n3(linR.R2_log), n3(annR.R2_log), '越高越好'],
    ['刑種準確率', pct(C.acc_lin), pct(C.acc_ann), '線性為 softmax 迴歸'], ['刑種 macro-F1', n3(C.f1_lin), n3(C.f1_ann), '三類平均'],
    ['參數量', n0(C.params_lin), n0(C.params_ann), '集成為 5 個模型合計'], ['可解釋性', '高（係數即效果）', '低（需事後解釋）', ''],
  ], [1.6, 1.3, 1.3, 2], '線性迴歸與 ANN 集成之比較'));
  add(P(`以 2,000 次 bootstrap 重抽測試集，「線性迴歸 MAE − ANN MAE」的平均為 ${n2(C.mae_diff)} 日，95% 信賴區間為 [${n2(C.mae_diff_ci[0])}, ${n2(C.mae_diff_ci[1])}]；Wilcoxon 符號等級檢定 ${pfmt(C.wilcoxon_p)}。${ciExcl0 ? (C.mae_diff > 0 ? '信賴區間不含 0，ANN 的預測顯著較準，' : '信賴區間不含 0，線性迴歸顯著較準，') : '信賴區間包含 0，兩者差異不顯著，'}但差距不到 1 日。兩模型的預測相關係數高達 ${n3(C.r_pred)}，學到的主要規律幾乎相同；預測差距最大的前 5% 案件中，累犯比例 ${pct(C.gap_profile.recid_gap)}（全體 ${pct(C.gap_profile.recid_all)}）、實際判徒刑比例 ${pct(C.gap_profile.prison_gap)}（全體 ${pct(C.gap_profile.prison_all)}），分歧集中在較重、情狀複雜的案件。`));
  add(FIGURE('fig24_lin_vs_ann.png', '線性迴歸與 ANN 集成的預測差異'));
  const pg = C.pdp_grid;
  add(P(`部分相依圖（上圖左下）顯示兩模型學到的「金額 → 刑度」曲線：偷 1,000 元時，線性迴歸預測平均 ${n1(C.pdp_lin[pg.indexOf(1000)])} 日、ANN ${n1(C.pdp_ann[pg.indexOf(1000)])} 日；偷 10 萬元時分別為 ${n1(C.pdp_lin[pg.indexOf(100000)])} 日與 ${n1(C.pdp_ann[pg.indexOf(100000)])} 日。`));
  add(FIGURE('fig25_cm_lin_vs_ann.png', '刑種分類：線性（softmax 迴歸）與 ANN 集成之混淆矩陣'));
  add(H2('6.5 時間外推：用過去預測 2026 年'));
  const tsr = M.time_split;
  add(P(`以 2019～2025 年資料訓練的 ANN（最佳設定），預測 2026 年 ${n0(M.split.time_test)} 筆判決，MAE 為 ${n2(tsr.MAE_days)} 日、R² ${n3(tsr.R2_log)}、刑種準確率 ${pct(tsr.ACC)}，與隨機切分的測試結果（MAE ${n2(R['M8 ANN（調參）'].MAE_days)} 日）相近，表示量刑規律在年度之間大致穩定，模型可以推廣到新的年度。`));
  add(H2('6.6 置換特徵重要度'));
  add(P('置換重要度（permutation importance）的做法是：把測試集中某一個特徵的值隨機打亂（破壞它與刑度的關係），其他特徵不變，看預測變差多少；變差越多，代表模型越依賴這個特徵。經濟狀況、竊取標的、金額來源、審理法院這類由多個欄位組成的特徵，整組一起打亂。為了確認結果不是單一模型的偏好，同時計算 ANN 集成與 LightGBM，每個特徵重複 3 次取平均：'));
  add(FIGURE('fig13_feature_importance.png', '置換特徵重要度：ANN 集成與 LightGBM'));
  const IM = M.importance_full.slice().sort((a, b) => b.ann_mae - a.ann_mae);
  const ec = M.importance_full.find(r => r.group === '經濟狀況'), un = M.importance_full.find(r => r.group === '無業'), ct = M.importance_full.find(r => r.group === '審理法院');
  add(P(`兩個模型的排序高度一致。最重要的是**竊取金額**（打亂後 MAE 增加 ${n2(IM[0].ann_mae)} 日、刑種準確率下降 ${n1(IM[0].ann_acc)} 個百分點），其次為${IM.slice(1, 5).map(r => `${r.group}（+${n2(r.ann_mae)} 日）`).join('、')}。**審理法院**對刑種分類特別重要（準確率下降 ${n1(ct.ann_acc)} 個百分點），呼應第七章各院「罰金派／徒刑派」的差異。**經濟狀況**的重要度僅 +${n2(ec.ann_mae)} 日、**無業** +${n2(un.ann_mae)} 日，幾乎不影響預測：判決雖常寫「兼衡被告經濟狀況」，但對刑度的實際影響很小（詳見第八章）。`));
  add(TABLE(['特徵', 'ANN：MAE 增加(日)', 'ANN：準確率下降', 'LightGBM：MAE 增加(日)', 'LightGBM：準確率下降'],
    IM.map(r => [r.group, sgn(r.ann_mae, 2), sgn(r.ann_acc, 2), sgn(r.lgb_mae, 2), sgn(r.lgb_acc, 2)]), [1.4, 1.2, 1.2, 1.3, 1.3], '置換特徵重要度（全部特徵）', { size: 16 }));
  add(H2('6.7 為什麼準確率只有六成多？'));
  add(P(`除 k-NN 外，其餘模型的刑種準確率都落在 ${pct(Math.min(...names.filter(k => !k.startsWith('M0') && !k.startsWith('M4')).map(k => R[k].ACC)), 0)}～${pct(R[byACC[0]].ACC, 0)} 之間，換再強的模型也只能提升 1～2 個百分點，代表瓶頸不在模型，而在**資料本身缺少的資訊**：`));
  add(B('**判決書沒有寫的情狀**：前科的次數與距今時間、被告的實際經濟與家庭狀況、被害人的意見、犯罪動機等，都會影響量刑，但多數判決只用「審酌一切情狀」一語帶過。'));
  add(B('**刑種的界線本來就模糊**：同樣的案件，判「拘役 50 日」或「有期徒刑 2 月」在實際執行上差異不大（都可易科罰金），法官的選擇本身帶有隨機性。'));
  add(B(`**法官個人風格**：第七章發現法官之間的差異比法院之間更大。為了量化這一點，本研究做了一個「上限實驗」：讓 LightGBM 額外知道承辦法官是誰（實際預測時不可能事先知道），刑種準確率由 ${pct(JC.base_ACC)} 提升到 **${pct(JC.ACC)}**、MAE 由 ${n2(JC.base_MAE)} 降到 ${n2(JC.MAE_days)} 日。也就是說，光是「遇到哪位法官」就占了約 ${n1((JC.ACC - JC.base_ACC) * 100)} 個百分點的可預測性。`));
  add(P('因此，與其追求更複雜的模型，更有效的改進方向是**取得更多量刑資訊**，例如前科紀錄的細節，或以語言模型更完整地理解判決理由。'));
  add(NOTE('小結：模型比較', [
    `刑度預測最準：${byMAE[0]}（MAE ${n2(R[byMAE[0]].MAE_days)} 日）；刑種分類最準：${byACC[0]}（${pct(R[byACC[0]].ACC)}）。`,
    `ANN 集成比線性迴歸少 ${n2(C.mae_diff)} 日誤差（${ciExcl0 ? '顯著' : '不顯著'}），但兩者預測相關係數 ${n3(C.r_pred)}，學到的規律一致。`,
    '置換重要度：竊取金額 ≫ 前科、和解、法院、累犯 ≫ 經濟狀況（幾乎無影響）。',
    `準確率的瓶頸在資料而非模型：知道承辦法官可將準確率提升到 ${pct(JC.ACC)}。`,
  ]));
};
