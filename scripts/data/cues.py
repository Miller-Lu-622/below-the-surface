"""Label cues: what a product label says -> which topic and hidden point it should surface.

Each cue is a case-insensitive regular expression matched against label text after normalisation
(NFKC, lower case, no spaces between Chinese characters; see normalizeLabel in @bts/shared).
`point` is the index of the hidden point that answers that wording, or None for "this topic".
Run from the repo root: python3 scripts/data/cues.py
"""
import json

PATH = 'data/seed/topics.json'

CUES = {
    'rice-metals': [
        (r'大米|粳米|籼米|香米|\brice\b(?! cereal)', 0),
        (r'糙米|brown rice', 2),
        (r'米粉|米糊|rice cereal|婴幼儿谷物', 3),
        (r'gb ?2762', None),
    ],
    'produce': [
        (r'有机|organic', 5),
        (r'土豆|马铃薯|potato', 4),
        (r'gb ?2763|农药残留|pesticide', None),
    ],
    'aflatoxin': [
        (r'花生油|peanut oil|groundnut oil', 1),
        (r'压榨|浸出|pressed|solvent extracted', 1),
        (r'gb ?2761|黄曲霉|aflatoxin', 0),
        (r'花生|坚果|peanuts?\b|nuts\b', 2),
    ],
    'fish-mercury': [
        (r'剑鱼|旗鱼|鲨鱼|方头鱼|swordfish|shark|tilefish|king mackerel', 0),
        (r'甲基汞|mercury', 0),
        (r'牡蛎|生蚝|青口|贻贝|扇贝|蛤|mussels?|oysters?|clams?|scallops?|pipi|tuatua', 1),
        (r'金枪鱼|吞拿鱼|tuna|albacore', 3),
    ],
    'honey-tea': [
        (r'蜂蜜|honey', 0),
        (r'蜜膏|蜂蜜制品|调制蜂蜜|糖浆|syrup|honey blend', 1),
        (r'umf|mgo|m[aā]nuka|麦卢卡', 2),
        (r'gb ?14963', 1),
        (r'茶叶|绿茶|红茶|乌龙|普洱|\btea\b', 4),
    ],
    'eczema-creams': [
        (r'湿疹|eczema|婴儿霜|宝宝霜|抑菌乳膏|抑菌霜', 0),
        (r'卫消证字|消字号', 0),
        (r'立即见效|立刻见效|一抹就好|速效|instant relief', 1),
    ],
    'baby-gear': [
        (r'婴儿配方|较大婴儿|幼儿配方|奶粉|infant formula|follow-on formula', 0),
        (r'国食注字', 0),
        (r'纽扣电池|button batter|coin cell|cr2032|磁珠|magnets?\b', 1),
        (r'安全座椅|car seat|r129|i-size|1754', 2),
        (r'奶瓶|baby bottle|feeding bottle', 3),
        (r'gb ?31701', 4),
    ],
    'cosmetics': [
        (r'国妆特字', 0),
        (r'妆网备字|国妆网备|化妆品备案', 0),
        (r'美白|祛斑|淡斑|whitening|brightening|lightening', 2),
        (r'械字号面膜|医用面膜|医用敷料|wound dressing', 3),
        (r'染发|hair dye|hair colou?r', 4),
        (r'一夜|7天见效|overnight', 1),
    ],
    'sunscreen': [
        (r'spf ?\d*|防晒', 0),
        (r'pa\+{1,4}', 0),
        (r'防水|防汗|water[- ]?resistant|waterproof|sweat[- ]?proof', 1),
        (r'粉底|气垫|bb霜|cc霜|foundation|bb cream', 2),
        (r'upf ?\d*|防晒衣|gb/?t ?18830', 4),
    ],
    'plastics-heat': [
        (r'可微波|微波炉适用|微波炉可用|microwave[- ]?(safe|able)|microwavable', 0),
        (r'\bpp\b|聚丙烯|polypropylene|5号', 0),
        (r'\bps\b|聚苯乙烯|polystyrene|泡沫餐盒|6号', 2),
        (r'保鲜膜|cling ?film|plastic wrap', 3),
        (r'\bpc\b|聚碳酸酯|polycarbonate|bpa|双酚', 1),
        (r'食品级|food[- ]?grade|食品接触用|for food contact|food[- ]?safe', 0),
        (r'gb ?4806\.7', 0),
    ],
    'cookware': [
        (r'密胺|仿瓷|melamine', 1),
        (r'201 ?(不锈钢|stainless)|(不锈钢|stainless steel) ?201\b', 2),
        (r'不粘|non-?stick|ptfe|特氟龙|teflon', 3),
        (r'釉|glaze|陶瓷|ceramic|porcelain', 0),
        (r'铝锅|铝制|aluminium|aluminum', 5),
    ],
    'furniture': [
        (r'无醛|零甲醛|0甲醛|formaldehyde[- ]free|no added formaldehyde|\bnaf\b', 0),
        (r'\benf\b|\be0\b|\be1\b|e0级|e1级', 0),
        (r'甲醛|formaldehyde', 2),
        (r'gb/?t ?39600|gb ?18580|gb ?50325|gb/?t ?18883', 0),
    ],
    'textiles': [
        (r'免烫|抗皱|non-?iron|wrinkle[- ]?free|easy[- ]care', 1),
        (r'gb ?18401|[abc]类|class [abc]\b', 0),
        (r'oeko-?tex', 0),
    ],
    'power': [
        (r'\b3c\b|\bccc\b', 0),
        (r'充电宝|移动电源|power ?bank', 0),
        (r'\d+ ?wh\b|瓦时|mah|毫安时', 1),
        (r'插线板|排插|power ?strip|power ?board|multi-?box|gb ?2099', 2),
        (r'锂电池|锂离子|lithium|li-?ion', 3),
        (r'电动自行车|电动车|e-?bike|gb ?43854', 4),
    ],
    'water-purifiers': [
        (r'nsf(/ansi)? ?\d+|ansi ?\d+', 0),
        (r'tested to|按.{0,6}标准测试|符合nsf', 1),
        (r'\bwqa\b|gold seal', 1),
        (r'卫水字|涉水批件|涉水产品', 0),
        (r'反渗透|reverse osmosis|\bro\b', 4),
        (r'滤芯|filter cartridge|更换周期', 2),
    ],
    'nasal-rinse': [
        (r'洗鼻|鼻腔冲洗|生理性海水|nasal (rinse|wash|irrigation)|sinus rinse|neti', 1),
        (r'洗鼻盐|rinse salt|sinus rinse salt|saline', 5),
    ],
    'eyewear': [
        (r'美瞳|彩色隐形|彩片|colou?red contact|cosmetic lens', 0),
        (r'隐形眼镜|角膜接触镜|contact lens', 0),
        (r'护理液|多功能护理|lens solution|multipurpose solution', 1),
        (r'uv ?400|100% ?uv|防紫外线|uva/uvb', 2),
        (r'偏光|polari[sz]ed', 3),
        (r'防蓝光|blue[- ]?light', 4),
    ],
    'masks': [
        (r'yy ?0469|医用外科口罩|surgical mask', 2),
        (r'yy/?t ?0969|一次性使用医用口罩', 2),
        (r'gb ?19083|医用防护口罩', 2),
        (r'gb ?2626|kn95|kn90|kp\d+', 3),
        (r'n95|niosh', 0),
        (r'儿童口罩|kids?\'? mask|child(ren)?\'?s? mask', 4),
    ],
    'label-codes': [
        (r'国药准字', 0),
        (r'国械注[准进]|械注准|械备|医疗器械备案', 0),
        (r'蓝帽|国食健注|食健备|保健食品', 0),
        (r'卫消证字', 0),
        (r'\bsc ?\d{6,}', 1),
        (r'\bq/\w+', 3),
        (r'健字号|卫食健字|卫进食健字', 2),
    ],
    'medicines': [
        (r'对乙酰氨基酚|扑热息痛|paracetamol|acetaminophen', 0),
        (r'感冒|cold (and|&) flu|cold relief|flu relief', 0),
        (r'非处方|\botc\b', None),
    ],
    'herbal-supplements': [
        (r'马兜铃|关木通|广防己|青木香|aristolochi', 0),
        (r'减肥|瘦身|壮阳|降糖|slimming|weight loss|fat burn|male enhancement', 1),
        (r'硫磺|硫熏|sulph|sulf', 2),
        (r'膳食补充|dietary supplement|herbal supplement', 3),
    ],
    'meat-eggs': [
        (r'无抗|antibiotic[- ]free|no antibiotics|raised without antibiotics', 0),
        (r'瘦肉精|克伦特罗|莱克多巴胺|ractopamine|clenbuterol', 1),
        (r'鸡蛋|可生食|溏心|\beggs?\b', 3),
        (r'猪肝|鸡肝|腰子|内脏|offal|\bliver\b', 2),
        (r'解冻|thaw', 5),
    ],
    'pet-food': [
        (r'全价|complete (and|&) balanced|complete feed|完全营养', 0),
        (r'零食|拌饭|补充性|间歇喂食|intermittent|supplemental|\btreats?\b|topper|complementary', 0),
        (r'all life stages|全阶段|全期', 1),
        (r'木糖醇|xylitol', 2),
        (r'无谷|grain[- ]?free', 6),
        (r'生骨肉|冻干|\braw\b|freeze[- ]dried|barf', 5),
    ],
    'toothpaste': [
        (r'ppm|单氟磷酸钠|氟化钠|氟化亚锡|sodium (mono)?fluoro?phosphate|sodium fluoride|stannous fluoride', 0),
        (r'无氟|fluoride[- ]free|no fluoride', 3),
        (r'美白牙膏|whitening toothpaste|whitening', 4),
        (r'儿童牙膏|kids?\'? toothpaste|children\'?s toothpaste', 2),
        (r'牙膏|toothpaste', 1),
    ],
    'repellents': [
        (r'deet|避蚊胺', 0),
        (r'派卡瑞丁|埃卡瑞丁|picaridin|icaridin', 0),
        (r'ir ?3535|驱蚊酯', 0),
        (r'柠檬桉|lemon eucalyptus|\bpmd\b|\bole\b', 3),
        (r'驱蚊手环|wristband|超声波|ultrasonic|驱蚊草', 2),
        (r'\bwp\d+|农药登记', 1),
        (r'驱蚊|防蚊|mosquito|insect repellent', 1),
    ],
    'kids-fever': [
        (r'滴剂|infant drops|\bdrops\b', 0),
        (r'混悬液|suspension|口服溶液|\bsyrup\b', 0),
        (r'mg ?/ ?(5 ?)?ml|毫克/毫升', 0),
        (r'量杯|喂药器|dosing (cup|syringe)|measuring (cup|spoon|syringe)', 1),
        (r'阿司匹林|乙酰水杨酸|aspirin', 3),
        (r'对乙酰氨基酚|paracetamol|acetaminophen', 2),
        (r'布洛芬|ibuprofen|退烧|退热|fever', 4),
    ],
    'air-purifiers': [
        (r'cadr', 1),
        (r'适用面积|suitable for.{0,12}m(2|²)|room size', 0),
        (r'\bccm\b', 2),
        (r'类hepa|hepa[- ]?(type|like|style)', 3),
        (r'负离子|ioni[sz]er|anion|等离子|plasma', 4),
        (r'更换滤网|filter life|replace(ment)? filter', 5),
        (r'gb/?t ?18801', None),
    ],
    'heaters': [
        (r'电热毯|electric blanket|heated (under)?blanket', 0),
        (r'取暖器|电暖器|暖风机|油汀|\bheater\b|oil column', 1),
        (r'燃气取暖|gas heater|unflued|\blpg\b', 3),
        (r'热水袋|hot[- ]water bottle', 5),
        (r'倾倒|tip-?over', 1),
        (r'gb ?4706\.(8|23)', None),
    ],
}

topics = json.load(open(PATH))
seen = set()
for t in topics:
    cues = CUES.get(t['_id'], [])
    n = len(t['en']['hidden'])
    for re_, p in cues:
        assert p is None or 0 <= p < n, (t['_id'], re_, p)
    t['cues'] = [{'re': re_.replace("\\'", "'"), 'point': p} for re_, p in cues]  # JS regex: no \' escapes
    seen.add(t['_id'])
unknown = set(CUES) - seen
assert not unknown, unknown

with open(PATH, 'w') as f:
    json.dump(topics, f, ensure_ascii=False, indent=2)
    f.write('\n')
print(sum(len(t['cues']) for t in topics), 'cues on', sum(1 for t in topics if t['cues']), 'topics')
