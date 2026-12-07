"""08_manual_sample.py — 隨機抽取清洗後樣本，輸出抽取結果與原文關鍵片段，供人工逐筆核對"""
import os, re, json, glob, sys
import pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
import importlib.util
spec = importlib.util.spec_from_file_location('p', os.path.join(os.path.dirname(__file__), '02_parse.py')); p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
ROOT = os.path.join(os.path.dirname(__file__), '..')
N = int(sys.argv[1]) if len(sys.argv) > 1 else 60
SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 2026
EXCL = set(open(sys.argv[3]).read().split()) if len(sys.argv) > 3 else set()   # 排除先前看過的樣本
df = pd.read_parquet(os.path.join(ROOT, 'data', 'processed', 'clean.parquet'))
df = df[~df.jid.isin(EXCL)].sample(N, random_state=SEED)
need = set(df.jid)
txt = {}
for f in glob.glob(os.path.join(ROOT, 'data', 'raw', '*.json')):
    c = os.path.basename(f).split('_')[0]
    if not any(j.startswith(c) for j in need): continue
    for d in json.load(open(f, encoding='utf-8'))['docs']:
        if d['jid'] in need: txt[d['jid']] = re.sub(r'\s+', '', d['text'])
for i, (_, r) in enumerate(df.iterrows()):
    t = txt[r.jid]
    main, _ = p.split_main(t)
    tt = re.sub(r'附錄[^附]{0,30}法條.*?(?=附件|附表|$)', '', t, flags=re.S)
    hits = [tt[max(0, m.start() - 10):m.end()] for m in re.finditer(r'(%s|%s|%s)[^。；，、元]{0,14}?%s' % (p.VALUE_KW, p.TOTAL_KW, p.CASH_KW, p.AMT), tt)]
    allm = [tt[max(0, m.start() - 14):m.end()] for m in re.finditer(p.AMT, tt)]
    allm = [a for a in allm if '折算' not in a and '以下罰金' not in a][:8]
    rc = [t[max(0, m.start() - 25):m.end() + 10] for m in re.finditer('累犯', t)][:2]
    st = [t[max(0, m.start() - 20):m.end() + 10] for m in re.finditer('和解|調解|賠償', t)][:2]
    print(f'##### {i+1} {r.jid}')
    print('MAIN :', (main or '')[:110])
    print(f'PARSE: {r.pen_type} {r.sent_days:.0f}日 | amount={r.amount:.0f} ({r.amount_src}) | recid={r.recidivist} settled={r.settled} item={r.item_cat}')
    print('HITS :', hits[:5]); print('ALL元:', allm)
    print('RECID:', rc); print('SETTL:', st)
