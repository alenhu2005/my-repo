# 臺灣各地方法院普通竊盜罪竊取金額與量刑差異之分析及人工神經網路預測

期末專題：以司法院裁判書系統 2019/01–2026/11 全國 22 所地方法院的竊盜判決（118,543 筆）為資料，
經清洗後得到 35,237 筆「單一被告、單一普通竊盜罪、適用 2019 年修正後新法」的判決，分析竊取金額與量刑的關係、
各地方法院（及法官）在「偷同樣金額」時的量刑差異，並以 NumPy 線性迴歸與 PyTorch 人工神經網路（ANN）預測刑度與刑種。

## 線上量刑預測器

👉 **https://alenhu2005.github.io/my-repo/**

輸入竊取金額（滑桿）、竊取標的、審理法院、經濟狀況與 16 項量刑情狀，即時比較 9 種模型（線性迴歸、交互作用迴歸、k-NN、隨機森林、HistGB、LightGBM、ANN、ANN 集成、綜合集成）的預測刑度、平均刑度的 95% 信賴區間與刑種機率，
並顯示「同樣案件換一個法院」與「金額變化」的預測曲線。模型參數匯出為 `docs/*.json`，預測完全在瀏覽器內計算。

## 主要結果

| 項目 | 結果 |
|---|---|
| 資料 | 原始判決 118,543 筆 → 分析樣本 36,294 筆 |
| 金額與刑度 | 控制其他因素後，金額加倍，刑度約增加 23% |
| 法院差異 | 控制案件特徵後，法院效果顯著（F = 83.9，p < 0.001） |
| 法官差異 | 殘差 R²：只用法院 0.053 → 改用法官 0.203 |
| 經濟狀況 | 控制前科、累犯等因素後，貧困／勉持比小康以上僅高 0.7%／3.8% |
| 緩刑 | 無前科且已和解者 92% 獲緩刑；控制其他因素後，有期徒刑獲緩刑的勝算為拘役的 0.70 倍 |
| 準確率上限 | 額外知道承辦法官，LightGBM 刑種準確率由 65.0% 升至 68.8% |

### 測試集模型比較（不使用判決年度）

| 模型 | MAE（日） | 刑種準確率 |
|---|---|---|
| M0 平均數 baseline | 22.54 | 55.9% |
| M1 線性迴歸（不含法院） | 16.37 | 63.4% |
| M2 線性迴歸（含法院） | 16.16 | 65.1% |
| M3 交互作用迴歸 | 15.92 | 64.7% |
| M4 k 近鄰（k-NN） | 17.56 | 59.2% |
| M5 隨機森林 | 16.04 | 64.6% |
| M6 梯度提升樹（HistGB） | 15.77 | 64.3% |
| M7 LightGBM（調參） | 15.67 | 65.0% |
| M8 ANN（調參） | 15.80 | 65.2% |
| M9 ANN 集成（5 個模型） | 15.71 | 65.3% |
| M10 ANN＋文字 | 16.03 | 65.8% |
| M11 綜合集成 | 15.64 | 65.1% |

## 檔案結構

```
src/
  00_count.py           各法院各年度判決筆數
  01_scrape.py          逐院逐月下載判決全文（法學資料檢索系統）
  textnum.py            國字／阿拉伯數字金額轉換
  02_parse.py           全文解析：主文、刑度、金額、情狀變數、竊取標的、法官
  03_clean.py           排除條件與清洗漏斗、刑度換算
  04_analysis.py        描述統計、法院固定效果、趨勢
  04b_extra.py          同金額比較、速查表、情狀效果、法官排行（經驗貝氏收縮）
  05_model.py           12 個模型的訓練與調參（NumPy、scikit-learn、LightGBM、PyTorch）
  05b_model_figs.py     模型比較、迴歸 vs ANN、法院反事實、置換重要度、法官上限實驗
  05c_export_web.py     匯出網頁版模型
  05d_ci.py             平均刑度 95% 信賴區間（解析解＋bootstrap）
  06_diagrams.py        流程圖與 ANN 架構圖
  07_preprocess.py      前處理說明圖表
  08_manual_sample.py   人工抽查抽樣
  09_validate_system.py 與司法院系統交叉驗證
  10_update_readme.py   依最新結果更新 README
report/                 Word（docx）與 PPT（pptxgenjs）產生程式
figures/                所有圖表
output/                 分析結果（CSV/JSON）與期末報告 Word、PPT（匿名版、實名版）
docs/                   GitHub Pages 量刑預測器（index.html + model.json）
run_all.sh              一鍵重跑：清洗 → 分析 → 模型 → 報告
```

## 重現方式

```bash
pip install numpy pandas pyarrow scipy statsmodels scikit-learn lightgbm matplotlib requests segno
pip install torch --index-url https://download.pytorch.org/whl/cpu
python3 src/01_scrape.py        # 下載判決（約 2–3 小時，需能連線至 judgment.judicial.gov.tw）
cd report && npm install pptxgenjs image-size@1 docx && cd ..
./run_all.sh                    # 清洗、分析、模型、產生報告（約 10 分鐘）
```

## 資料說明

- 原始判決全文與中間資料（`data/raw/`、`data/processed/`）含當事人姓名，**未上傳**；執行 `src/01_scrape.py` 即可重新下載。
- 圖表中的中文字型為 Noto Sans CJK TC。
- 法官偏離為控制可觀察案件特徵後的統計結果，可能受分案方式等未觀察因素影響，不代表對個別法官量刑妥當性的評價。
