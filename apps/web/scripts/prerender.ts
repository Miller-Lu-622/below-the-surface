/**
 * Static site generation for the GitHub Pages build.
 *
 * After `vite build` (the browser bundle) and `vite build --ssr` (src/entry-server.tsx), this renders
 * every route in both languages with the same React tree and loaders the browser uses, and writes
 * dist/<path>/index.html with the page's own title, description, canonical URL, hreflang
 * alternates, Open Graph tags and JSON-LD. The browser then hydrates that HTML.
 * Also writes 404.html (the plain app shell, for unknown paths), sitemap.xml, robots.txt and the
 * service worker (sw.js), whose precache list is only known once every file exists.
 *
 * Run from apps/web: tsx scripts/prerender.ts
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { catalog as toCatalog, type Lang, type Snapshot } from '@bts/shared';
import strings from '../src/i18n/strings.json' with { type: 'json' };

const SITE = (process.env.SITE_URL ?? 'https://miller-lu-622.github.io/below-the-surface').replace(/\/$/, '');
const DIST = resolve('dist');
const LANGS: Lang[] = ['en', 'zh'];

const { render } = (await import(pathToFileURL(resolve('dist-ssr/entry-server.js')).href)) as {
  render: (path: string, s: Snapshot) => Promise<{ html: string; status: number }>;
};
const snapshot: Snapshot = JSON.parse(readFileSync(join(DIST, 'data/snapshot.json'), 'utf8'));
const cat = toCatalog(snapshot);
const shell = readFileSync(join(DIST, 'index.html'), 'utf8');
writeFileSync(join(DIST, '404.html'), shell); // unknown paths: the app shell renders a 404 or follows a legacy link

interface Page { path: string; title?: string; description: string; type?: 'article'; modified?: string; jsonLd?: object; noindex?: boolean }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (s: string) => s.replace(/\*\*/g, '').replace(/<[^>]+>/g, '');
const prefixed = (lang: Lang, path: string) => (lang === 'zh' ? (path === '/' ? '/zh' : `/zh${path}`) : path);
const urlOf = (lang: Lang, path: string) => `${SITE}${prefixed(lang, path).replace(/\/?$/, '/')}`;

function pagesFor(lang: Lang): Page[] {
  const t = strings[lang];
  const zh = lang === 'zh';
  const pages: Page[] = [
    { path: '/', description: t.lede },
    { path: '/situations', title: t.sitH, description: t.sitP },
    { path: '/things', title: t.thgH, description: t.thgP },
    { path: '/standards', title: t.idxH, description: t.idxP },
    { path: '/scan', title: t.scanH, description: t.scanP },
    { path: '/admin', title: zh ? '内容管理' : 'Content admin', description: zh ? '编辑主题、查看修改记录。' : 'Edit topics and review their history.', noindex: true },
    {
      path: '/architecture', title: zh ? '技术架构' : 'Architecture',
      description: zh ? '一个 MERN + 微服务项目：网关、内容、搜索和进度服务，MongoDB、NATS 事件，以及无后端的静态构建。' : 'A MERN + microservices reference project: gateway, content, search and progress services, MongoDB, NATS events and a static no-backend build.',
    },
  ];
  for (const f of cat.fields) pages.push({ path: `/fields/${f._id}`, title: f[lang].title, description: f[lang].description });
  for (const s of cat.situations) pages.push({ path: `/situations/${s._id}`, title: s[lang].title, description: s[lang].description });
  for (const topic of snapshot.topics) {
    const x = topic[lang];
    pages.push({
      path: `/topics/${topic._id}`, title: x.title, description: plain(x.summary), type: 'article', modified: topic.updated,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: x.title,
        description: plain(x.summary),
        inLanguage: zh ? 'zh-CN' : 'en',
        dateModified: topic.updated,
        url: urlOf(lang, `/topics/${topic._id}`),
        isPartOf: { '@type': 'WebSite', name: strings[lang].brand, url: urlOf(lang, '/') },
        citation: topic.sources.map((s) => ({ '@type': 'CreativeWork', name: s[lang], ...(s.url ? { url: s.url } : {}) })),
      },
    });
  }
  return pages;
}

function head(lang: Lang, p: Page): string {
  const brand = strings[lang].brand;
  const title = p.title ? `${p.title} · ${brand}` : `${brand} · ${lang === 'zh' ? 'Below the Surface' : '水面之下'}`;
  const desc = plain(p.description);
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    ...(p.noindex ? ['<meta name="robots" content="noindex">'] : []),
    `<link rel="canonical" href="${urlOf(lang, p.path)}">`,
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l === 'zh' ? 'zh-CN' : 'en'}" href="${urlOf(l, p.path)}">`),
    `<link rel="alternate" hreflang="x-default" href="${urlOf('en', p.path)}">`,
    `<meta property="og:type" content="${p.type ?? 'website'}">`,
    `<meta property="og:site_name" content="${esc(brand)}">`,
    `<meta property="og:locale" content="${lang === 'zh' ? 'zh_CN' : 'en_US'}">`,
    `<meta property="og:title" content="${esc(p.title ?? title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${urlOf(lang, p.path)}">`,
    `<meta property="og:image" content="${SITE}/social.png">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    ...(p.modified ? [`<meta property="article:modified_time" content="${p.modified}">`] : []),
    ...(p.jsonLd ? [`<script type="application/ld+json">${JSON.stringify(p.jsonLd).replace(/</g, '\\u003c')}</script>`] : []),
  ];
  return tags.join('\n');
}

/** The shell's generic tags are replaced by the page's own. */
function page(lang: Lang, p: Page, body: string): string {
  const html = shell
    .replace(/<html lang="[^"]*">/, `<html lang="${lang === 'zh' ? 'zh-CN' : 'en'}">`)
    .replace(/<title>[\s\S]*?<\/title>\n?/, '')
    .replace(/<meta (name="description"|property="og:[^"]+"|name="twitter:[^"]+")[^>]*>\n?/g, '')
    .replace('</head>', `${head(lang, p)}\n</head>`)
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`);
  if (!html.includes(body)) throw new Error(`no #root in the shell for ${p.path}`);
  return html;
}

const urls: { loc: string; lastmod?: string; alt: string }[] = [];
let n = 0;
for (const lang of LANGS) {
  for (const p of pagesFor(lang)) {
    const path = prefixed(lang, p.path);
    const { html, status } = await render(path, snapshot);
    if (status !== 200) throw new Error(`${path} rendered with status ${status}`);
    const file = join(DIST, path === '/' ? '' : path.slice(1), 'index.html');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, page(lang, p, html));
    if (!p.noindex) urls.push({ loc: urlOf(lang, p.path), lastmod: p.modified, alt: urlOf(lang === 'en' ? 'zh' : 'en', p.path) });
    n++;
  }
}

writeFileSync(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<xhtml:link rel="alternate" hreflang="${u.loc.includes('/zh/') ? 'en' : 'zh-CN'}" href="${u.alt}"/></url>`).join('\n')}
</urlset>
`);
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
writeServiceWorker();
console.log(`prerendered ${n} pages (${LANGS.join(', ')}) + 404.html, sitemap.xml, robots.txt, sw.js`);

/**
 * Offline support, written by hand rather than generated by a plugin so every rule is visible:
 * - install: precache the app shell (404.html renders any route from the snapshot), the two home
 *   pages, the scanner page, the hashed JS/CSS, the snapshot, manifest and icons;
 * - pages: network first, so content is always fresh online; offline, the cached copy of that page,
 *   else the shell, which routes on the client;
 * - hashed assets and the OCR engine/models: cache first (they never change under the same name);
 *   the OCR files go into their own cache that survives new versions, so scanning works offline
 *   after the first scan;
 * - the snapshot: network first, falling back to the cached copy;
 * - Google Fonts: stale-while-revalidate, so text keeps its fonts offline.
 * A new version waits until every tab of the old one is closed (no skipWaiting), so an open page
 * never loses the files it was built with.
 */
function writeServiceWorker() {
  const assets = readdirSync(join(DIST, 'assets')).filter((f) => !f.endsWith('.map')).map((f) => `assets/${f}`);
  const shellFiles = ['', 'zh/', 'scan/', 'zh/scan/', '404.html', 'data/snapshot.json', 'manifest.webmanifest',
    'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', ...assets];
  const version = createHash('sha1').update(JSON.stringify(shellFiles)).update(shell).update(readFileSync(join(DIST, 'data/snapshot.json'))).digest('hex').slice(0, 12);
  const sw = `// Generated by apps/web/scripts/prerender.ts. Version ${version}.
const VERSION = ${JSON.stringify(version)};
const SHELL = 'bts-shell-' + VERSION, PAGES = 'bts-pages', OCR = 'bts-ocr', FONTS = 'bts-fonts';
const BASE = new URL(self.registration.scope).pathname;
const PRECACHE = ${JSON.stringify(shellFiles)};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE.map((p) => BASE + p))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('bts-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

const put = (cache, req, res) => { if (res.ok) { const copy = res.clone(); caches.open(cache).then((c) => c.put(req, copy)); } return res; };
const cacheFirst = (cache) => async (req) => (await caches.match(req)) ?? put(cache, req, await fetch(req));
const networkFirst = (cache, fallback) => async (req) => {
  try { return put(cache, req, await fetch(req)); }
  catch (err) { return (await caches.match(req, { ignoreSearch: true })) ?? (fallback && (await caches.match(BASE + fallback))) ?? Promise.reject(err); }
};
const staleWhileRevalidate = (cache) => async (req) => {
  const hit = await caches.match(req);
  const fresh = fetch(req).then((res) => put(cache, req, res)).catch(() => hit);
  return hit ?? fresh;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return e.respondWith(staleWhileRevalidate(FONTS)(req));
  if (url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  const path = url.pathname.slice(BASE.length);
  if (req.mode === 'navigate') return e.respondWith(networkFirst(PAGES, '404.html')(req));
  if (path.startsWith('ocr/')) return e.respondWith(cacheFirst(OCR)(req));
  if (path.startsWith('assets/') || path.startsWith('icons/')) return e.respondWith(cacheFirst(SHELL)(req));
  if (path === 'data/snapshot.json') return e.respondWith(networkFirst(SHELL)(req));
});
`;
  writeFileSync(join(DIST, 'sw.js'), sw);
}
