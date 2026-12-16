// Renders the app icons (PNG) from the brand mark with headless Chromium.
// Usage: node scripts/make-icons.mjs  → apps/web/public/icons/*.png
import { chromium } from '@playwright/test';

const MARK = '<path d="M9 13l4-5 3 3 2-2 3 4z" fill="#fff"/><path d="M5 14.5h20" stroke="#9fcfdf" stroke-width="1.4"/><path d="M8.5 15.5l3.5 8 6 1.5 4-6.5-1-3z" fill="#4f8fab"/>';
// any: rounded tile like the favicon; maskable: full-bleed background, mark inside the 80% safe zone
const svg = (maskable) => maskable
  ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><rect width="30" height="30" fill="#0b1a26"/><g transform="translate(4.5 4.5) scale(.7)">${MARK}</g></svg>`
  : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><rect width="30" height="30" rx="9" fill="#0b1a26"/>${MARK}</svg>`;
const out = [
  ['icon-192.png', 192, false], ['icon-512.png', 512, false],
  ['maskable-512.png', 512, true], ['apple-touch-icon.png', 180, true],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, maskable] of out) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg(maskable)}`);
  await page.screenshot({ path: `apps/web/public/icons/${name}`, omitBackground: true });
}
await browser.close();
console.log('icons:', out.map((o) => o[0]).join(', '));
