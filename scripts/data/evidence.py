"""One-off migration (v9): give every source a kind and every hidden point an evidence record.

evidence[i] = {"refs": [source indexes that back hidden point i], "checked": date the claim was
compared with the source's original text, or None}. Only claims actually compared with an
official copy get a date; everything else stays "cited" (has a source) or "open" (needs one).
Run from the repo root: python3 scripts/data/evidence.py
"""
import json
import re

PATH = 'data/seed/topics.json'
CHECKED = '2026-12-16'

REFS = {
    'rice-metals': [[2], [0, 1], [0], [0], [], []],
    'produce': [[], [], [], [], [], [1]],
    'aflatoxin': [[0], [], [], [0], [], [0]],
    'fish-mercury': [[0], [2], [], [0, 1], []],
    'honey-tea': [[], [0], [1, 2], [], []],
    'eczema-creams': [[0], [], [], [0]],
    'baby-gear': [[0], [], [1], [], [], []],
    'cosmetics': [[0], [], [0], [0], []],
    'sunscreen': [[], [1], [], [1], [0]],
    'plastics-heat': [[0, 1], [1], [1], [], []],
    'cookware': [[0], [0], [], [], [], []],
    'furniture': [[0], [1], [], [], [1]],
    'textiles': [[0], [0], [0], [0]],
    'power': [[], [1], [], [1], []],
    'water-purifiers': [[0], [0], [], [], []],
    'nasal-rinse': [[0], [0], [0], [], [0], [], [0]],
    'eyewear': [[0], [1], [], [], []],
    'masks': [[1], [1], [], [0], []],
    'label-codes': [[0], [0, 1], [0], []],
    'medicines': [[1, 0], [], [1], []],
    'herbal-supplements': [[1, 0], [0], [], []],
    'meat-eggs': [[0], [], [], [], [], []],
    'pet-food': [[0], [0], [2], [2], [2], [], [1]],
    'toothpaste': [[0], [2], [1, 2], [], []],
    'repellents': [[0, 1], [2], [], [0], [0]],
    'kids-fever': [[2], [0, 1], [0], [1], [1]],
    'air-purifiers': [[0], [], [0], [2], [2], [0]],
    'heaters': [[0], [0], [0], [0], [0], [0]],
    'pollution-reporting': [[], [1], [], [], [2], [0]],
    'info-requests': [[0], [0], [0], [], [0]],
    'consumer-complaints': [[2], [], [], [], []],
    'rental-contracts': [[0], [], [], [0], [1]],
    'labor-disputes': [[0], [], [1], [1], [0]],
}

# Claims compared with an official copy of the source (see CHANGELOG v9 for the pages read).
CHECKS = {
    'pollution-reporting': [5],          # Environmental Protection Law Art. 57 (gov.cn)
    'info-requests': [1, 2],             # OGI Regulations Arts. 29, 33, 51 (gov.cn)
    'labor-disputes': [0, 2, 3, 4],      # Labour Contract Law Arts. 37, 46, 82; LDMA Law Arts. 5, 27, 53
}

# Official copies the checks were made against replace the generic database links.
URLS = {
    ('pollution-reporting', 0): 'https://www.gov.cn/zhengce/2014-04/25/content_2666434.htm',
    ('info-requests', 0): 'https://www.gov.cn/zhengce/content/2019-04/15/content_5382991.htm',
    ('labor-disputes', 0): 'https://jiangsu.chinatax.gov.cn/art/2012/12/28/art_23636_2998.html',
    ('labor-disputes', 1): 'https://www.12371.cn/2020/06/28/ARTI1593274747633855.shtml',
}


def kind(en: str) -> str:
    if re.match(r'(GB|GB/T)\s', en):
        return 'standard'
    if re.search(r'\b(Law|Code|Regulations|Measures)\b', en):
        return 'law'
    if re.search(r'et al\.', en):
        return 'research'
    if re.match(r'(NMPA|CNCA|New Zealand|NZTA|National|Ministry|China pesticide|Fire and Emergency)', en):
        return 'regulator'
    if re.match(r'(WHO|US |IARC|NHS|Cancer Society|KidsHealth)', en):
        return 'health'
    return 'body'


topics = json.load(open(PATH))
for t in topics:
    refs = REFS[t['_id']]
    n = len(t['en']['hidden'])
    assert len(refs) == n == len(t['zh']['hidden']), t['_id']
    for i, s in enumerate(t['sources']):
        s['kind'] = kind(s['en'])
        if (t['_id'], i) in URLS:
            s['url'] = URLS[(t['_id'], i)]
    checked = set(CHECKS.get(t['_id'], []))
    t['evidence'] = [{'refs': r, 'checked': CHECKED if i in checked else None} for i, r in enumerate(refs)]
    for i in checked:
        assert refs[i], f'{t["_id"]}:{i} checked without a source'

with open(PATH, 'w') as f:
    json.dump(topics, f, ensure_ascii=False, indent=2)
    f.write('\n')

from collections import Counter
print(Counter(s['kind'] for t in topics for s in t['sources']))
ev = [e for t in topics for e in t['evidence']]
print(len(ev), 'points:', sum(1 for e in ev if e['checked']), 'checked,', sum(1 for e in ev if e['refs'] and not e['checked']), 'cited,', sum(1 for e in ev if not e['refs']), 'open')
