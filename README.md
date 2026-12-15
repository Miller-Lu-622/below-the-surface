# The Fine Print · 小字

The hidden precautions and the standards to look for in everyday products. English by default, with a Chinese switch.

日常用品里隐藏的注意事项和要认准的标准。默认英文，可切换中文。

## Structure

- **Home**: seven product categories, each with example topics
- **Category**: its topics, with the key standards as chips
- **Topic**: bottom line → standards to look for (mark, meaning, where to verify) → figure → hidden precautions → why → sources
- **Standards index**: every mark, code and standard on the site, searchable

Categories: Food · Baby & kids · Personal care · Home & kitchen · Electrical · Medical supplies · Medicines & supplements (21 topics).

## Build

One dependency-free `index.html`: vanilla HTML, CSS and JavaScript.

- Hash routing (`#food`, `#rice-metals`, `#standards`)
- View Transitions API with shared-element morphs between category cards, headers and topic titles; falls back to instant swaps
- Scroll-driven reading progress bar (`animation-timeline: scroll()`), staggered entrances, animated figure bars
- Light and dark themes via `light-dark()`, `prefers-reduced-motion` respected
- Content lives in data arrays: `CATS` (categories), `TP` (topics), `FIG` (figures), `T` (UI strings)

Adding a topic: append an object to `TP` with `en` and `zh` blocks, then a line in `LOG`.

> For general education only; not a substitute for professional advice. 科普整理，不替代专业意见。
