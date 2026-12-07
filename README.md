# 臺灣各地方法院普通竊盜罪竊取金額與量刑差異之分析及人工神經網路預測

期末專題：以司法院裁判書系統 2019/01–2026/11 全國 22 所地方法院的竊盜判決（118,543 筆）為資料，
經清洗後得到 35,237 筆「單一被告、單一普通竊盜罪、適用 2019 年修正後新法」的判決，分析竊取金額與量刑的關係、
各地方法院（及法官）在「偷同樣金額」時的量刑差異，並以 NumPy 線性迴歸與 PyTorch 人工神經網路（ANN）預測刑度與刑種。

## 線上量刑預測器

👉 **https://alenhu2005.github.io/my-repo/**

輸入竊取金額（滑桿）、審理法院、判決年度與 15 項量刑情狀，即時比較 NumPy 線性迴歸與 PyTorch ANN 的預測刑度、刑種機率，
並顯示「同樣案件換一個法院」與「金額變化」的預測曲線。模型權重匯出為 `docs/model.json`，預測完全在瀏覽器內計算。

## 主要結果

| 項目 | 結果 |
|---|---|
| 金額與刑度 | 控制其他因素後，金額加倍，刑度約增加 23% |
| 法院差異 | 控制 15 項情狀後，法院效果顯著（F = 81.8，p < 0.001）；新北地院約 −32%、南投地院約 +38% |
| 法官差異 | 殘差 R²：只用法院 0.054 → 改用法官 0.203 |
| ANN vs 線性迴歸 | 測試集 MAE 15.8 日 vs 16.4 日，差異顯著（95% CI 0.46–0.80 日） |
| 外部驗證 | 與司法院事實型量刑資訊系統同條件查詢，刑種比例差距 ≤1 個百分點 |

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
  05_model.py           NumPy 線性迴歸、梯度提升樹、PyTorch ANN、超參數搜尋、迴歸 vs ANN
  06_diagrams.py        流程圖與 ANN 架構圖
  07_preprocess.py      前處理說明圖表
  08_manual_sample.py   人工抽查抽樣
  09_validate_system.py 與司法院系統交叉驗證
report/                 Word（docx）與 PPT（pptxgenjs）產生程式
figures/                所有圖表
output/                 分析結果（CSV/JSON）與期末報告 Word、PPT（匿名版、實名版）
docs/                   GitHub Pages 量刑預測器（index.html + model.json）
run_all.sh              一鍵重跑：清洗 → 分析 → 模型 → 報告
```

## 重現方式

```bash
pip install numpy pandas pyarrow scipy statsmodels scikit-learn matplotlib requests
pip install torch --index-url https://download.pytorch.org/whl/cpu
python3 src/01_scrape.py        # 下載判決（約 2–3 小時，需能連線至 judgment.judicial.gov.tw）
cd report && npm install pptxgenjs image-size@1 docx && cd ..
./run_all.sh                    # 清洗、分析、模型、產生報告（約 10 分鐘）
```

## 資料說明

- 原始判決全文與中間資料（`data/raw/`、`data/processed/`）含當事人姓名，**未上傳**；執行 `src/01_scrape.py` 即可重新下載。
- 圖表中的中文字型為 Noto Sans CJK TC。
- 法官偏離為控制可觀察案件特徵後的統計結果，可能受分案方式等未觀察因素影響，不代表對個別法官量刑妥當性的評價。
