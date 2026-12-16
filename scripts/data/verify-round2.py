"""Evidence round 2 (2026-12-16): claims citing English-language official pages.

Each page below was read (built-in browser or fetch) and the claim compared with it.
- SUPPORTED as written            -> checked
- supported once reworded to match -> text changed, checked
- page read but doesn't cover it   -> that source removed from the point (it becomes "source needed")
- page unreachable (bot wall, 403) -> left as cited
Run from the repo root: python3 scripts/data/verify-round2.py
"""
import json

PATH = 'data/seed/topics.json'
DAY = '2026-12-16'

# Specific pages read, replacing site homepages.
URLS = {
    ('rice-metals', 0): 'https://www.fda.gov/food/environmental-contaminants-food/what-you-can-do-limit-exposure-arsenic',
    ('nasal-rinse', 0): 'https://www.cdc.gov/naegleria/prevention/sinus-rinsing.html',
    ('pet-food', 1): 'https://www.fda.gov/animal-veterinary/outbreaks-and-advisories/fda-investigation-potential-link-between-certain-diets-and-canine-dilated-cardiomyopathy',
    ('pet-food', 2): 'https://www.aspca.org/pet-care/aspca-poison-control/people-foods-avoid-feeding-your-pets',
    ('toothpaste', 2): 'https://www.nhs.uk/live-well/healthy-teeth-and-gums/taking-care-of-childrens-teeth/',
    ('repellents', 0): 'https://www.cdc.gov/mosquitoes/prevention/index.html',
    ('kids-fever', 1): 'https://kidshealth.org.nz/fever',
    ('air-purifiers', 2): 'https://www.epa.gov/indoor-air-quality-iaq/guide-air-cleaners-home',
    ('fish-mercury', 1): 'https://www.fda.gov/food/consumers/advice-about-eating-fish',
}

# Reworded to say exactly what the source says. (topic, index): (en lead, en text, zh lead, zh text)
REWRITE = {
    ('rice-metals', 3): (
        'Vary babies’ grains',
        'Rice cereal shouldn’t be a baby’s only grain. The FDA passes on paediatric advice to feed a variety, such as oat, barley and multigrain cereals.',
        '宝宝的谷物要换着吃',
        '米粉不应是宝宝唯一的谷物。美国 FDA 转述儿科建议：换着吃燕麦、大麦和多谷物米粉。'),
    ('repellents', 3): (
        'Children',
        'Don’t use oil of lemon eucalyptus (OLE) or PMD on children under 3. For other repellents, follow the age on the label.',
        '儿童',
        '3 岁以下儿童不要用柠檬桉油（OLE）或 PMD；其他驱蚊产品按标签上的适用年龄使用。'),
    ('kids-fever', 4): (
        'Treat the child, not the number',
        'A fever by itself doesn’t tell you how sick a child is, so watch the child. Any baby under 3 months with a fever needs to see a health professional urgently.',
        '看孩子，不只看体温',
        '体温本身说明不了孩子病得多重，要看孩子的状态。3 个月以下的宝宝发烧要尽快看医生。'),
    ('nasal-rinse', 0): (
        'Hot tap water isn’t safer',
        'Water from the heater was never boiled, and the amoeba can grow in water heaters and household pipes.',
        '热水管的水并不更安全',
        '热水器出来的水没有烧开过，而这种阿米巴可以在热水器和家里的水管中生长。'),
    ('nasal-rinse', 1): (
        'Only “distilled” or “sterile” bottled water counts',
        'Ordinary bottled or mineral water is made for drinking. For rinsing, the CDC asks for water labelled “distilled” or “sterile”, or tap water boiled and cooled.',
        '只有标明“蒸馏”或“无菌”的瓶装水才行',
        '普通瓶装水、矿泉水是用来喝的。洗鼻要用标明“蒸馏”或“无菌”的水，或者烧开后放凉的自来水。'),
    ('nasal-rinse', 2): (
        'Boil for a full minute',
        'A rolling boil for 1 minute, or 3 minutes above about 2,000 m (6,500 ft), then let it cool.',
        '滚沸要满 1 分钟',
        '大滚 1 分钟；海拔约 2000 米（6500 英尺）以上滚 3 分钟，再放凉。'),
    ('nasal-rinse', 4): (
        'Keep boiled water covered',
        'Store unused boiled water in a clean, sanitised container with a tight lid.',
        '烧好的水要加盖保存',
        '没用完的开水装进清洁消毒过、盖子拧紧的容器里。'),
    ('pet-food', 2): (
        'Xylitol is dangerous for dogs',
        'It sweetens sugar-free gum, sweets, baked goods and some toothpastes, and can crash a dog’s blood sugar and damage its liver.',
        '木糖醇对狗很危险',
        '无糖口香糖、糖果、烘焙食品和一些牙膏里都有，会让狗血糖骤降，还可能伤肝。'),
    ('toothpaste', 2): (
        'Amount matters for kids',
        'A smear under 3 and a pea-sized amount from 3 to 6, using children’s toothpaste with at least 1,000 ppm fluoride.',
        '儿童要控制用量',
        '3 岁以下抹薄薄一层，3–6 岁豌豆大小，用含氟量不低于 1000 ppm 的儿童牙膏。'),
}

# Compared with the cited page as written, and supported.
CHECKED = {
    'fish-mercury': [0, 3],          # FDA means: swordfish 0.995 vs salmon 0.022 ppm; albacore "Good", light "Best"
    'repellents': [3, 4],            # CDC: no OLE/PMD under 3; sunscreen first, then repellent
    'kids-fever': [3, 4],            # KidsHealth NZ: never aspirin (Reye); under 3 months see a professional urgently
    'air-purifiers': [4],            # EPA: ozone is a lung irritant; avoid ozone-producing cleaners
    'pet-food': [2, 4, 6],           # ASPCA xylitol, grapes/raisins, alliums; FDA DCM: causation not established
    'toothpaste': [1, 2],            # NHS: spit don't rinse; smear / pea-sized, >= 1,000 ppm
    'nasal-rinse': [0, 1, 2, 4],     # CDC sinus rinsing page
    'rice-metals': [3],              # FDA: variety of grains for infants
}

# The cited page was read and does not cover the claim: drop that source from the point.
DROP = {
    ('rice-metals', 2): 0,      # FDA pages read say nothing on brown vs white rice
    ('aflatoxin', 5): 0,        # WHO fact sheet: liver cancer, no hepatitis B
    ('air-purifiers', 3): 2,    # EPA guide doesn't distinguish "HEPA-type"
    ('repellents', 0): 0,       # CDC/EPA pages don't say % = duration
    ('pet-food', 3): 2,         # ASPCA people-foods page doesn't cover lilies
    ('masks', 1): 1,            # NIOSH respirators page doesn't cover facial hair
}

topics = json.load(open(PATH))
by_id = {t['_id']: t for t in topics}

for (tid, i), url in URLS.items():
    by_id[tid]['sources'][i]['url'] = url

for (tid, i), (le, te, lz, tz) in REWRITE.items():
    t = by_id[tid]
    t['en']['hidden'][i].update(lead=le, text=te)
    t['zh']['hidden'][i].update(lead=lz, text=tz)
    t['updated'] = DAY

# toothpaste point 2 is now checked against NHS only
by_id['toothpaste']['evidence'][2]['refs'] = [2]

for (tid, i), src in DROP.items():
    e = by_id[tid]['evidence'][i]
    assert src in e['refs'], (tid, i, e)
    e['refs'] = [r for r in e['refs'] if r != src]

for tid, idx in CHECKED.items():
    for i in idx:
        e = by_id[tid]['evidence'][i]
        assert e['refs'], (tid, i)
        e['checked'] = DAY

with open(PATH, 'w') as f:
    json.dump(topics, f, ensure_ascii=False, indent=2)
    f.write('\n')

ev = [e for t in topics for e in t['evidence']]
print(len(ev), 'points:', sum(1 for e in ev if e['checked']), 'checked,',
      sum(1 for e in ev if e['refs'] and not e['checked']), 'cited,', sum(1 for e in ev if not e['refs']), 'open')
