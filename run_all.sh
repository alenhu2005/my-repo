#!/bin/bash
# 一鍵重跑：清洗 → 分析 → 模型 → 圖表 → 報告（匿名版＋實名版）
set -e
cd "$(dirname "$0")/src"
python3 02_parse.py
python3 03_clean.py
python3 04_analysis.py
python3 04b_extra.py
python3 05_model.py
python3 05b_model_figs.py
python3 05d_ci.py
python3 05e_day_model.py
python3 05f_detail_gain.py
python3 05c_export_web.py
python3 06_diagrams.py
python3 07_preprocess.py
python3 09_validate_system.py
cd ../report
export NODE_PATH=$PWD/node_modules:/usr/local/lib/node_modules_global
python3 code_shots.py && node code_shots.js   # 簡報用程式碼截圖（行號取自目前的原始碼）
for v in 0 1; do NAMED=$v node build_docx.js; NAMED=$v node build_pptx.js; done
cd ../src && python3 10_update_readme.py
