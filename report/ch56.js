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
    ['案件細節', '前案入監、接續犯、偷多樣、徒手、夜間等', '12', '0/1 後標準化（見 4.10 節）'],
    ['審理法院', '22 所地方法院', '1（索引）', '線性與樹模型用 one-hot；ANN 用 Embedding 層'],
  ], [1.1, 2.6, 1, 2.6], '模型輸入特徵', { size: 18, align: [AL, AL, AlignmentType.CENTER, AL] }));
  add(P('標準化只用**訓練集**的平均數與標準差計算，再套用到驗證集與測試集，避免測試資料的資訊洩漏到訓練過程。'));
  add(CODE(`z  = (log10(金額) - mean) / std
X  = np.column_stack([z, z**2] + 情狀旗標(16) + 金額來源(3) + 經濟狀況(4) + 竊取標的(10) + 案件細節(12))   # 47 維
mu, sd = X[train].mean(0), X[train].std(0) + 1e-6      # 只用訓練集
Xs = (X - mu) / sd`));
  add(H2('5.3 資料切分：訓練集、驗證集、測試集'));
  add(P(`依固定亂數種子（seed = 42）將資料隨機切成三份：**訓練集 70%（${n0(M.split.train)} 筆）**用來更新模型參數、**驗證集 15%（${n0(M.split.val)} 筆）**用來挑選超參數、決定何時停止訓練以及挑選集成成員、**測試集 15%（${n0(M.split.test)} 筆）**只在最後評估一次。所有模型使用完全相同的切分，結果可以直接比較。`));
  add(P(`另外做一組**時間外推測試**：以 2019～2025 年判決（${n0(M.split.time_train)} 筆）訓練，預測 2026 年判決（${n0(M.split.time_test)} 筆），檢驗模型能否推廣到「未來」的案件。`));
  add(H2('5.4 比較的模型'));
  add(P('本研究比較 5 個迴歸／分類模型，從最簡單的線性模型到 PyTorch 神經網路與集成；另外以平均數 baseline 作為比較基準，並加上一個專門猜確切天數的 M6（見 6.8 節）：'));
  add(TABLE(['模型', '類型', '說明'], [
    ['M0 平均數 baseline', '比較基準', '迴歸一律預測訓練集平均，分類一律預測最多的類別'],
    ['M1 線性迴歸', '線性（NumPy 手刻）', '正規方程式 β = (XᵀX + λI)⁻¹Xᵀy，含法院 one-hot；刑種以手刻 softmax 迴歸（梯度下降）'],
    ['M2 交互作用迴歸', '線性＋交互項', `加入金額 × 情狀、情狀 × 情狀、金額 × 法院等交互項（共 ${n0(R['M2 交互作用迴歸'].n_features)} 個特徵），以 Ridge 正則化（λ = ${M.inter_lambda}）`],
    ['M3 LightGBM', '梯度提升樹（調參）', '隨機搜尋 16 組超參數，驗證集 early stopping'],
    ['M4 ANN 集成', 'PyTorch × 5', '隨機搜尋 24 組超參數後，以最佳設定用 5 個不同亂數種子訓練，預測取平均'],
    ['M5 綜合集成', '集成', `M1～M4 中驗證集表現最好的 3 個模型平均：${M.ens_members.map(short).join('、')}`],
    ['M6 天數分類模型', '分類（LightGBM＋ANN）', '直接預測「最可能判幾天」，見 6.8 節'],
  ], [1.6, 1.4, 4], '比較的模型', { size: 17, align: [AL, AL, AL] }));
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
  add(B('**隱藏層**：Linear → BatchNorm → ReLU → Dropout。BatchNorm 穩定訓練，Dropout 減少過度擬合。'));
  add(B('**集成（M4）**：同一組最佳超參數，用 5 個不同亂數種子各訓練一次，預測取平均。不同種子的模型會犯不同的隨機錯誤，平均後通常更穩定。'));
  add(CODE(`class SentencingNet(nn.Module):
    def __init__(self, n_feat, n_court, d_court=8, hidden=(256, 128), p=0.4):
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
  add(P(`交互作用迴歸的 Ridge 係數 λ（1～1000）與分類器正則化強度，也都以驗證集選擇。`));

  // ===== 第六章 =====
  add(H1('第六章　預測結果'));
  add(H2('6.1 竊取金額與刑度的關係'));
  add(P(`在建模之前，先觀察金額與刑度的原始關係（下圖）。金額越高，判有期徒刑的比例越高：竊取金額不到 100 元的案件，有期徒刑只占 ${pct(S.pen_share_by_amount['有期徒刑']['<100'])}；10 萬元以上則達 ${pct(S.pen_share_by_amount['有期徒刑']['≥10萬'])}。刑度中位數也從 ${n0(S.sent_median_by_amount['<100'])} 日一路增加到 ${n0(S.sent_median_by_amount['≥10萬'])} 日。`));
  add(FIGURE('fig04_amount_vs_sentence.png', '竊取金額與刑種比例、刑度之關係'));
  add(P(`控制累犯、和解、經濟狀況、法院、年度等因素後的迴歸估計顯示：在中位數金額附近，**金額加倍，刑度約增加 ${n1(S.amount_double_effect_pct)}%**；金額增加 10 倍，刑度約增加 ${n0(E.amount_10x_pct)}%。金額的影響是「遞減」的：從 100 元增加到 1,000 元的影響，大於從 1 萬元增加到 10 萬元。`));
  add(H2('6.2 測試集模型比較'));
  add(TABLE(['模型', 'MAE（日）', 'R²（log）', '刑種準確率', 'macro-F1', '日數：完全相同', '日數：±10日或±50%'],
    names.map(k => [k, n2(R[k].MAE_days), n3(R[k].R2_log), pct(R[k].ACC), n3(R[k].F1_macro), pct(R[k].DAY_ACC), pct(R[k].DAY_TOL)]),
    [2.6, 0.9, 0.9, 1, 0.9, 1.1, 1.3], `測試集（n = ${n0(ts.n_test)}）上各模型之表現`, { size: 16 }));
  const nz = names.filter(k => !k.startsWith('M0')), byTol = [...nz].sort((a, b) => R[b].DAY_TOL - R[a].DAY_TOL);
  add(P(`**日數準確率**：除了刑種，另外檢查模型預測的「天數」準不準。刑度先換算成日數（罰金 5,000 元與拘役 5 日都是 5 日），預測值四捨五入成整數後與實際日數比較，不論刑種。採兩種標準：`));
  add(B(`**完全相同**：預測天數與實際天數一模一樣才算對。`));
  add(B(`**±10 日或 ±50%（取較寬者）**：誤差在 10 日以內，或在實際天數的一半以內，就算對。刑度短的案件給 10 日空間（實際 20 日，猜 10～30 日算對）；刑度長的案件給一半的空間（實際 120 日，猜 60～180 日算對）。只用固定天數會對短刑度太寬鬆、對長刑度太嚴苛，因此採這個混合標準。`));
  add(P(`以 ±10 日或 ±50% 計，最好的是 ${byTol[0]}（${pct(R[byTol[0]].DAY_TOL)}），大部分模型約七成；平均數 baseline 只有 ${pct(baseR.DAY_TOL)}。若要求完全相同，各模型只有 ${pct(Math.min(...nz.map(k => R[k].DAY_ACC)))}～${pct(Math.max(...nz.map(k => R[k].DAY_ACC)))}：迴歸模型預測的是平均刑度（例如 23.7 日），但法官幾乎只判 10、15、20、30 日這類整數，所以預測值很難剛好落在實際天數上。專門猜確切天數的方法見 6.8 節。`));
  add(FIGURE('fig09_model_compare.png', '測試集模型比較'));
  add(P(`所有模型都遠優於平均數 baseline（MAE ${n1(baseR.MAE_days)} 日、準確率 ${pct(baseR.ACC)}）。**刑度預測最準的是 ${byMAE[0]}（MAE ${n2(R[byMAE[0]].MAE_days)} 日）**，其次為 ${byMAE[1]}（${n2(R[byMAE[1]].MAE_days)} 日）與 ${byMAE[2]}（${n2(R[byMAE[2]].MAE_days)} 日）；**刑種分類最準的是 ${byACC[0]}（${pct(R[byACC[0]].ACC)}）**。各模型的刑種準確率差距不到 ${n1((R[byACC[0]].ACC - R[byACC[byACC.length - 1]].ACC) * 100)} 個百分點。`));
  add(B(`**線性 vs 非線性**：加入交互作用項的 M2（${n2(R['M2 交互作用迴歸'].MAE_days)} 日）比一般線性迴歸 M1（${n2(R['M1 線性迴歸（含法院）'].MAE_days)} 日）好，說明「金額 × 情狀」的交互作用確實存在。`));
  add(B(`**樹模型**：經過調參的 LightGBM（${n2(R['M3 LightGBM（調參）'].MAE_days)} 日）能自動找出金額門檻與情狀組合，誤差比兩個線性模型小。`));
  add(B(`**ANN 集成**（${n2(R['M4 ANN 集成（5 個模型）'].MAE_days)} 日）比單一 ANN（${n2(M.ann_single.MAE_days)} 日）更準，驗證了集成可以降低隨機誤差。不含法院資訊的 ANN 測試集 MAE 為 ${n2(M.ann_nocourt.MAE_days)} 日、準確率 ${pct(M.ann_nocourt.ACC)}，加入法院後改善，代表法院資訊對預測有幫助。`));
  add(H2('6.3 ANN 集成在測試集上的預測'));
  add(P(`以 ${D.ann} 為代表：測試集中 **${pct(ts.within7)} 的案件預測誤差在 ±7 日內、${pct(ts.within15)} 在 ±15 日內、${pct(ts.within30)} 在 ±30 日內**；誤差中位數為 ${n1(ts.median_abs)} 日。依實際刑種看，罰金案件 MAE ${n1(ts.by_type_mae['罰金'])} 日、拘役 ${n1(ts.by_type_mae['拘役'])} 日、有期徒刑 ${n1(ts.by_type_mae['有期徒刑'])} 日：刑度越重，絕對誤差越大。`));
  add(FIGURE('fig23_test_error.png', 'ANN 集成測試集誤差分布與各金額區間誤差'));
  add(P('下表是從測試集隨機抽出的 12 筆案件，對照實際判決與 ANN 集成的預測：'));
  add(TABLE(['法院', '金額(元)', '標的', '累犯', '經濟', '實際判決', '實際(日)', 'ANN預測(日)', '預測刑種'],
    L.testEx.map(r => [r['法院'], r['竊取金額(元)'], r['標的'], r['累犯'], r['經濟'], r['實際判決'], r['實際(日)'], r['ANN預測(日)'], r['ANN預測刑種']]),
    [1.1, 1, 1.3, 0.6, 0.9, 1.5, 0.8, 1, 1], '測試集預測範例（隨機 12 筆）', { size: 16 }));
  add(FIGURE('fig11_pred_vs_actual.png', `最佳模型（${M.best}）之預測 vs 實際刑度，以及刑種分類混淆矩陣`));
  add(H3('實際判決與預測曲線的比較'));
  const AV = M.actual_vs_pred, AVt = AV.test, nmS = [[D.lin, '線性迴歸'], ['M3 LightGBM（調參）', 'LightGBM'], [D.ann, 'ANN 集成']];
  add(P(`下圖把實際判決畫成散點，再疊上模型的預測。左圖是測試集全部 ${n0(ts.n_test)} 筆判決：黑色虛線是每個金額區間實際刑度的中位數，彩色線是同一批案件模型預測值的中位數。三個模型的預測與實際中位數走勢一致，但預測中位數普遍比實際中位數低約兩成，例如竊取約 1 千元時，實際中位數 ${n0(AVt.actual['1000'])} 日，模型為 ${nmS.map(([k, l]) => `${l} ${n0(AVt[k]['1000'])} 日`).join('、')}；約 1 萬元時實際 ${n0(AVt.actual['10000'])} 日，模型 ${nmS.map(([k, l]) => `${l} ${n0(AVt[k]['10000'])} 日`).join('、')}。原因在於模型以 log 刑度訓練，預測的是「幾何平均」；實際刑度右偏且集中在 20、30 日這類整數，幾何平均會低於中位數。改用幾何平均比較，兩者就很接近：約 1 千元時實際 ${n1(AV.geo['1000'].actual)} 日、ANN 集成 ${n1(AV.geo['1000'].ann)} 日；約 1 萬元時實際 ${n1(AV.geo['10000'].actual)} 日、ANN 集成 ${n1(AV.geo['10000'].ann)} 日。也就是說，模型在 log 尺度上大致沒有偏誤，但若想知道「一般會判幾天」，實際判決的中位數會比模型的預測再高一些。`));
  add(P(`但散點本身非常分散：同樣竊取約 1 千元，實際刑度的第 10 到第 90 百分位落在 ${n0(AV.test_spread.p10_1k)}～${n0(AV.test_spread.p90_1k)} 日。右圖只看與「標準被告」條件相近的 ${n0(AV.n_std)} 件判決（初犯、坦承、簡易程序、未和解、贓物未發還、非共同犯罪），並畫出模型對標準被告的預測曲線：條件固定後散點仍然很散，但預測曲線與實際中位數走勢一致（${['1000', '10000'].filter(k => AV.std_actual[k] != null).map(k => `約 ${k === '1000' ? '1 千' : '1 萬'}元：實際 ${n0(AV.std_actual[k])} 日、ANN 集成 ${n0(AV.std_pred[D.ann][k])} 日`).join('；')}）。模型抓到的是「平均會判多少」，散點的寬度則是同樣條件下法官判決本身的差異，這也是 6.7、6.8 節準確率有上限的原因。線上預測器的「竊取金額與預測刑度」圖也可以疊加這些實際判決散點，並切換只看單一法院。`));
  add(FIGURE('fig34_actual_vs_pred.png', '實際判決散點與模型預測：左為測試集，右為條件相近的標準被告'));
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
  add(P(`以 2019～2025 年資料訓練的 ANN（最佳設定），預測 2026 年 ${n0(M.split.time_test)} 筆判決，MAE 為 ${n2(tsr.MAE_days)} 日、R² ${n3(tsr.R2_log)}、刑種準確率 ${pct(tsr.ACC)}，與隨機切分的測試結果（MAE ${n2(M.ann_single.MAE_days)} 日）相近，表示量刑規律在年度之間大致穩定，模型可以推廣到新的年度。`));
  add(H2('6.6 置換特徵重要度'));
  add(P('置換重要度（permutation importance）的做法是：把測試集中某一個特徵的值隨機打亂（破壞它與刑度的關係），其他特徵不變，看預測變差多少；變差越多，代表模型越依賴這個特徵。經濟狀況、竊取標的、金額來源、審理法院這類由多個欄位組成的特徵，整組一起打亂。為了確認結果不是單一模型的偏好，同時計算 ANN 集成與 LightGBM，每個特徵重複 3 次取平均：'));
  add(FIGURE('fig13_feature_importance.png', '置換特徵重要度：ANN 集成與 LightGBM'));
  const IM = M.importance_full.slice().sort((a, b) => b.ann_mae - a.ann_mae);
  const ec = M.importance_full.find(r => r.group === '經濟狀況'), un = M.importance_full.find(r => r.group === '無業'), ct = M.importance_full.find(r => r.group === '審理法院');
  add(P(`兩個模型的排序高度一致。最重要的是**竊取金額**（打亂後 MAE 增加 ${n2(IM[0].ann_mae)} 日、刑種準確率下降 ${n1(IM[0].ann_acc)} 個百分點），其次為${IM.slice(1, 5).map(r => `${r.group}（+${n2(r.ann_mae)} 日）`).join('、')}。**審理法院**對刑種分類特別重要（準確率下降 ${n1(ct.ann_acc)} 個百分點），呼應第七章各院「罰金派／徒刑派」的差異。**經濟狀況**的重要度僅 +${n2(ec.ann_mae)} 日、**無業** +${n2(un.ann_mae)} 日，幾乎不影響預測：判決雖常寫「兼衡被告經濟狀況」，但對刑度的實際影響很小（詳見第八章）。`));
  add(TABLE(['特徵', 'ANN：MAE 增加(日)', 'ANN：準確率下降', 'LightGBM：MAE 增加(日)', 'LightGBM：準確率下降'],
    IM.map(r => [r.group, sgn(r.ann_mae, 2), sgn(r.ann_acc, 2), sgn(r.lgb_mae, 2), sgn(r.lgb_acc, 2)]), [1.4, 1.2, 1.2, 1.3, 1.3], '置換特徵重要度（全部特徵）', { size: 16 }));
  add(H2('6.7 為什麼準確率只有六成多？'));
  add(P(`各模型的刑種準確率都落在 ${pct(Math.min(...names.filter(k => !k.startsWith('M0')).map(k => R[k].ACC)), 0)}～${pct(R[byACC[0]].ACC, 0)} 之間，換再強的模型也只能提升 1～2 個百分點，代表瓶頸不在模型，而在**資料本身缺少的資訊**：`));
  add(B('**判決書沒有寫的情狀**：前科的次數與距今時間、被告的實際經濟與家庭狀況、被害人的意見、犯罪動機等，都會影響量刑，但多數判決只用「審酌一切情狀」一語帶過。'));
  add(B('**刑種的界線本來就模糊**：同樣的案件，判「拘役 50 日」或「有期徒刑 2 月」在實際執行上差異不大（都可易科罰金），法官的選擇本身帶有隨機性。'));
  add(B(`**法官個人風格**：第七章發現法官之間的差異比法院之間更大。為了量化這一點，本研究做了一個「上限實驗」：讓 LightGBM 額外知道承辦法官是誰（實際預測時不可能事先知道），刑種準確率由 ${pct(JC.base_ACC)} 提升到 **${pct(JC.ACC)}**、MAE 由 ${n2(JC.base_MAE)} 降到 ${n2(JC.MAE_days)} 日。也就是說，光是「遇到哪位法官」就占了約 ${n1((JC.ACC - JC.base_ACC) * 100)} 個百分點的可預測性。`));
  add(P('因此，與其追求更複雜的模型，更有效的改進方向是**取得更多量刑資訊**，例如前科紀錄的細節，或以語言模型更完整地理解判決理由。'));
  // ---- 6.8 猜中確切天數 ----
  const DY = L.DY, DA = DY.acc, M6r = DA['M6 天數分類模型'], SC = DY.same_case, TL = DY.tolerance, MODEK = Object.keys(TL).find(k => k.startsWith('一律猜'));
  add(H2('6.8 猜中確切天數：M6 天數分類模型'));
  add(P(`迴歸模型（M1～M5）預測的是「平均會判幾天」，四捨五入後完全猜中的比例只有 ${pct(Math.min(...names.filter(k => !k.startsWith('M0')).map(k => R[k].DAY_ACC)))}～${pct(Math.max(...names.filter(k => !k.startsWith('M0')).map(k => R[k].DAY_ACC)))}。若目標是猜中確切天數，應該改問「**最可能判幾天**」，也就是把天數當成分類問題。M6 的做法如下：`));
  add(B(`**類別**：訓練集中出現 30 次以上的 ${DY.n_common} 種刑度（換算日數：${DY.common.join('、')} 日），涵蓋測試集 ${pct(DY.share_on_common_test)} 的案件；其他少見刑度歸到最接近的類別。`));
  add(B(`**LightGBM 多分類**：隨機搜尋 ${DY.lgb_search.length} 組超參數，以驗證集準確率挑選（最佳：num_leaves = ${DY.lgb_hp.num_leaves}、learning_rate = ${DY.lgb_hp.learning_rate}、min_child_samples = ${DY.lgb_hp.min_child_samples}，${DY.lgb_iters} 輪）。`));
  add(B(`**PyTorch ANN 分類**：比較 ${DY.ann_search.length} 種網路結構，以驗證集挑選（隱藏層 ${DY.ann_cfg.hidden.join('–')}、Dropout ${DY.ann_cfg.dropout}），輸出層為 ${DY.n_common} 類 softmax，再用 5 個亂數種子集成。`));
  add(B(`**M6**：兩者的機率各占一半取平均，機率最高的天數就是預測。權重事先固定為各半，沒有用測試集調整。`));
  add(TABLE(['方法', '驗證集', '測試集：第一猜中', '測試集：前三猜中'],
    Object.entries(DA).map(([k, v]) => [k, pct(v.val), pct(v.test), pct(v.top3)]), [2.6, 1, 1.3, 1.3], '天數分類模型完全猜中天數的比例', { size: 17 }));
  const tolKeys = [['exact', '完全相同'], ['pm5', '±5日'], ['pm10', '±10日'], ['pct50', '±50%'], ['tol', '±10日或±50%']];
  const tolRows = [MODEK, 'M1 線性迴歸（含法院）', 'M4 ANN 集成（5 個模型）', 'M5 綜合集成', 'M6 天數分類模型'];
  add(TABLE(['模型', ...tolKeys.map(x => x[1])], tolRows.map(k => [k, ...tolKeys.map(([q]) => pct(TL[k][q]))]), [2.6, 1, 1, 1, 1, 1.3], '各種誤差範圍下的命中率（測試集）', { size: 17 }));
  add(FIGURE('fig33_day_accuracy.png', '各誤差範圍的命中率，以及天數分類模型的第一、前三猜中率'));
  add(P(`M6 完全猜中天數的比例是 **${pct(M6r.test)}**，約為迴歸模型的 ${n0(M6r.test / Math.max(...names.filter(k => !k.startsWith('M0')).map(k => R[k].DAY_ACC)))}～${n0(M6r.test / Math.min(...names.filter(k => !k.startsWith('M0')).map(k => R[k].DAY_ACC)))} 倍；讓它列出最可能的三個天數，有 ${pct(M6r.top3)} 會包含正確答案。對照組「${MODEK}」也有 ${pct(TL[MODEK].exact)}，代表刑度本來就集中在少數幾個數字上。但在寬鬆標準（±10 日或 ±50%）下，M6 與迴歸模型差不多（${pct(TL['M6 天數分類模型'].tol)} 對 ${pct(TL['M5 綜合集成'].tol)}）：M6 猜錯時不在乎錯多遠，迴歸模型則是盡量靠近。兩種模型各有用途：想知道「大概判多少」用迴歸，想知道「最可能判幾天」用 M6。`));
  add(H3('完全猜中天數的上限'));
  const ex = SC.example, exDays = ex.days.slice(0, 8).map(([d, n]) => `${d} 日 ${n} 件`).join('、');
  add(P(`為什麼完全猜中只有兩成？把在資料欄位上條件相同的案件放在一起看：同一個法院、同一個金額區間、同一類標的、同樣的經濟狀況，且前科、累犯、自白、和解、返還等 16 項情狀全部相同。這樣的組別中，案件數 20 件以上的有 ${SC.n_groups} 組、共 ${n0(SC.n_cases)} 件，每組的判決結果中位數有 ${n0(SC.median_distinct)} 種不同的天數。`));
  add(P(`最大的一組是${ex.court} ${ex.n} 件：竊取金額 ${(([lo, hi]) => `${n0(lo + 1)}～${n0(hi)}`)(ex.amt_bin.match(/[\d.]+/g).map(Number))} 元、標的「${ex.item}」。這些案件在資料欄位上條件相同，判決卻分成 ${Object.entries(ex.pen).map(([k, v]) => `${k} ${v} 件`).join('、')}，天數則有 ${exDays} 等 ${ex.days.length} 種，最常見的也只占 ${pct(ex.days[0][1] / ex.n)}。`));
  add(P(`把 ${SC.n_groups} 組平均起來，**就算完全知道每一組最常判幾天，每次都猜那個天數，也只能猜中約 ${pct(SC.top_share, 0)}**。這是用目前資料猜確切天數的實際上限；M6 的 ${pct(M6r.test)} 已經接近這個上限。另外，即使讓模型額外知道承辦法官是誰，完全猜中率也只從 ${pct(M6r.test)} 提高到 ${pct(DY.judge_ceiling_acc)}。剩下的差異來自判決書沒有寫出的因素（被告當庭態度、前科的實際內容、被害人意見等），以及同樣情況下法官本來就會在 20 日、30 日之間選擇的隨機性。`));
  add(P('這個上限是粗估：同一組的金額仍落在一個區間內（例如 1～500 元，組內金額越高通常判得越重），組別也沒有考慮 6.9 節的案件細節，所以組內案件並不是真的一模一樣。不過 6.9 節的實驗顯示，即使加入更多細節，準確率也只小幅提升，因此「法官的裁量本來就有差異」仍是主要原因。'));
  // ---- 6.9 資訊越細，預測越準嗎？ ----
  const DG = L.DG, G = DG.rows, av = G.filter(r => r.kind === 'available'), hs = G.find(r => r.kind === 'hindsight'), lk = G.find(r => r.kind === 'leak');
  const first = av[0], last = av[av.length - 1], prev = av[av.length - 2];
  add(H2('6.9 資訊越細，預測越準嗎？'));
  add(P('如果詢問預測的人能提供越細緻的案件資訊，模型是否就能越準？為了回答這個問題，本研究以相同的 LightGBM 設定與相同的資料切分，一層一層加入更細的資訊，觀察測試集成績的變化：'));
  add(TABLE(['加入的資訊', '特徵數', 'MAE（日）', '刑種準確率', '完全猜中天數'], G.map(r => [r.stage, r.n_features, n2(r.MAE_days), pct(r.ACC), pct(r.DAY_ACC)]),
    [3.4, 0.9, 1, 1.1, 1.2], '逐層加入資訊後的測試集成績（前 5 列可用於預測；後 2 列為對照）', { size: 17 }));
  add(P(`**資訊越細，模型確實越準，但進步越來越小。**只用金額時 MAE ${n2(first.MAE_days)} 日、刑種準確率 ${pct(first.ACC)}；加入 16 項情狀後，誤差下降最多。之後每加一層，進步都在 1 日以內；最後加入 12 項案件細節，MAE 由 ${n2(prev.MAE_days)} 日降到 ${n2(last.MAE_days)} 日、刑種準確率由 ${pct(prev.ACC)} 變成 ${pct(last.ACC)}。`));
  add(P(`表中最後兩列是預測當下拿不到的資訊，只用來對照。額外知道承辦法官，刑種準確率可達 ${pct(hs.ACC)}，代表法官之間的裁量差異是剩下誤差的主要來源之一。加入判決文字後準確率看起來升到 ${pct(lk.ACC)}，但逐字檢查發現，文字中混有「易科罰金之折算」「易服勞役」等描述刑度執行方式的用語，以及法官、書記官姓名。這等於讓模型偷看答案，稱為**資料洩漏**（data leakage），不能用於預測新案件。因此 12 項案件細節都只在刪除這些句子之後的本文中抽取（見 4.10 節）。`));
  add(P('結論：使用者提供越細的資訊，預測確實越準；但在判決書記載得到的範圍內，進步有限。剩下的差異主要來自判決書沒有寫出的因素，以及同樣情況下法官本來就會做出不同選擇的裁量空間。'));
  add(NOTE('小結：模型比較', [
    `刑度預測最準：${byMAE[0]}（MAE ${n2(R[byMAE[0]].MAE_days)} 日）；刑種分類最準：${byACC[0]}（${pct(R[byACC[0]].ACC)}）。`,
    `ANN 集成比線性迴歸少 ${n2(C.mae_diff)} 日誤差（${ciExcl0 ? '顯著' : '不顯著'}），但兩者預測相關係數 ${n3(C.r_pred)}，學到的規律一致。`,
    '置換重要度：竊取金額 ≫ 前科、和解、法院、累犯 ≫ 經濟狀況（幾乎無影響）。',
    `準確率的瓶頸在資料而非模型：知道承辦法官可將準確率提升到 ${pct(JC.ACC)}。`,
    `日數準確率（±10 日或 ±50%）約七成；完全猜中天數最好的是 M6 天數分類模型（${pct(M6r.test)}），資料欄位條件相同的案件上限約 ${pct(SC.top_share, 0)}。`,
    `資訊越細越準，但進步有限：加入 12 項案件細節後 MAE ${n2(L.DG.rows.filter(r => r.kind === 'available').slice(-1)[0].MAE_days)} 日；判決文字的「進步」來自資料洩漏，不能使用。`,
  ]));
};
