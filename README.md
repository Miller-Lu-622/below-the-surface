# Below the Surface · 水面之下

**Live site:** https://miller-lu-622.github.io/below-the-surface/

![Below the Surface home page](screenshot.png)

What every industry knows and rarely says: the standards and marks behind everyday things, approval tiers, unseen contaminants, mechanisms and usage traps. English by default, with a Chinese switch.

每个行业都知道、却很少明说的事：背后的标准与标识、审批级别、看不见的污染物、原理和使用陷阱。默认英文，可切换中文。

## Structure

- **Home**: illustrated iceberg hero, eight fields with example topics, recently added topics
- **Field**: its topics, with the key standards as chips
- **Topic**: in one line → standards & marks (mark, meaning, where to verify) → figure → below the surface (hidden points) → how it works → sources
- **Situations**: 11 life situations (moving house, a new baby, travel, winter…), each gathering its topics
- **Things A–Z**: 117 things, from albacore to xylitol, grouped A–Z (Chinese grouped by pinyin initial)
- **Standards index**: every mark, code and standard on the site, searchable
- **Search palette**: ⌘K / Ctrl+K or `/` searches things, situations, topics, fields and standards at once

Fields: Food & farming · Children & parenting · Beauty & personal care · Home & materials · Electrical & energy · Medical devices · Pharmacy & supplements · Pets (28 topics).


## Design: invisible ink (v6)

- **UV-torch hero**: a back-of-pack label of marketing claims. Move the cursor (or tap) and a UV beam shows the fact printed underneath each claim.
- **Redacted hidden points**: on every topic, the "Below the surface" points start under ink bars that pull back one by one as you reach them (or tap / Reveal all).
- **Discover**: one hidden point at a time, at random, with a count of how many you've uncovered (stored only in your browser).
- Earlier designs are kept: [/ocean/](https://miller-lu-622.github.io/below-the-surface/ocean/) (v5, tag `v5-ocean`) and [/classic/](https://miller-lu-622.github.io/below-the-surface/classic/) (v3, tag `v3-bright`).

## Build

One dependency-free `index.html`: vanilla HTML, CSS and JavaScript.

- Hash routing (`#food`, `#rice-metals`, `#standards`)
- View Transitions API with shared-element morphs between category cards, headers and topic titles; falls back to instant swaps
- Scroll-driven reading progress bar (`animation-timeline: scroll()`), staggered entrances, animated figure bars
- Ocean-depth design: a full-bleed iceberg scene with animated waterline and caustics, bands that darken from surface to abyss, glass cards, and a depth gauge that maps scroll to 0–4,000 m; `prefers-reduced-motion` respected
- The previous bright design is kept at [`/classic/`](https://miller-lu-622.github.io/below-the-surface/classic/) (git tag `v3-bright`)
- Content lives in data arrays: `CATS` (fields), `TP` (topics), `KW` (things per topic), `SC` (situations), `FIG` (figures), `T` (UI strings)

Adding a topic: append an object to `TP` with `en` and `zh` blocks, add its things to `KW`, list it in any matching `SC` situations, then a line in `LOG`.

> For general education only; not a substitute for professional advice. 科普整理，不替代专业意见。
