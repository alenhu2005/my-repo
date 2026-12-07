"""textnum.py — 中文/阿拉伯數字金額與刑期轉換工具"""
import re

CN_DIGIT = {'零': 0, '〇': 0, '一': 1, '壹': 1, '二': 2, '貳': 2, '兩': 2, '两': 2, '三': 3, '參': 3, '叁': 3, '參': 3,
            '四': 4, '肆': 4, '五': 5, '伍': 5, '六': 6, '陸': 6, '七': 7, '柒': 7, '八': 8, '捌': 8, '九': 9, '玖': 9}
CN_UNIT = {'十': 10, '拾': 10, '百': 100, '佰': 100, '千': 1000, '仟': 1000}
FW = str.maketrans('０１２３４５６７８９，．', '0123456789,.')
NUM_CHARS = '0-9０-９,，.．零〇一壹二貳兩两三參叁四肆五伍六陸七柒八捌九玖十拾百佰千仟萬万億'
NUM_RE = '[%s]+' % NUM_CHARS


def _small(s):
    """處理萬以下的部分，可混合阿拉伯數字，例如 '2,000'、'貳仟伍佰'、'3千5百'"""
    s = s.replace(',', '')
    if not s:
        return 0
    if re.fullmatch(r'\d+(\.\d+)?', s):
        return float(s)
    total, cur = 0, None
    i = 0
    while i < len(s):
        ch = s[i]
        m = re.match(r'\d+(\.\d+)?', s[i:])
        if m:
            cur = float(m.group(0)); i += len(m.group(0)); continue
        if ch in CN_DIGIT:
            cur = CN_DIGIT[ch]
        elif ch in CN_UNIT:
            total += (cur if cur is not None else 1) * CN_UNIT[ch]
            cur = None
        else:
            return None
        i += 1
    if cur is not None:
        total += cur
    return total


def cn2num(s):
    """'1萬2,000' -> 12000；'壹萬貳仟' -> 12000；'3.5萬' -> 35000；'700' -> 700"""
    if s is None:
        return None
    s = s.translate(FW).replace('，', ',').replace('万', '萬').strip(',.')
    if not s:
        return None
    total = 0
    if '億' in s:
        a, s = s.split('億', 1)
        v = _small(a) if a else 1
        if v is None: return None
        total += v * 1e8
    if '萬' in s:
        a, s = s.split('萬', 1)
        v = _small(a) if a else 1
        if v is None: return None
        total += v * 1e4
    v = _small(s)
    if v is None:
        return None
    return total + v
