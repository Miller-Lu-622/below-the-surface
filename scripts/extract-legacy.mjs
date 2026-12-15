// One-off: pull the content arrays out of the legacy single-file site into seed JSON.
// Usage: node scripts/extract-legacy.mjs legacy/index.html data/seed
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';

const [src = 'index.html', out = 'data/seed'] = process.argv.slice(2);
const html = readFileSync(src, 'utf8');
const js = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
const cut = (from, to) => js.slice(js.indexOf(from), js.indexOf(to));
const code = [
  cut('const T={', 'const view='),
  cut('const KW={', 'const scOf='),
  'globalThis.__D={T,IC,CATS,TP,KW,SC,LOG};',
].join('\n');
const ctx = { L: 'en' };
vm.createContext(ctx);
vm.runInContext(code, ctx);
const { T, IC, CATS, TP, KW, SC, LOG } = ctx.__D;

const pair = (a) => ({ title: a[0], description: a[1] });
const lang = (x) => ({
  title: x.t,
  summary: x.s,
  bottomLine: x.b,
  standards: x.std.map(([mark, meaning, verify]) => ({ mark, meaning, verify })),
  hidden: x.hid.map(([lead, text, critical]) => ({ lead, text, critical: !!critical })),
  why: x.why.map(([heading, body]) => ({ heading, body })),
});

const fields = CATS.map((c, order) => ({ _id: c.id, order, en: pair(c.en), zh: pair(c.zh) }));
const topics = TP.map((t, order) => ({
  _id: t.id,
  field: t.c,
  order,
  updated: t.d,
  figure: t.fig ?? null,
  recent: t.v === 3,
  en: lang(t.en),
  zh: lang(t.zh),
  things: KW[t.id] ?? { en: [], zh: [] },
  sources: t.src.map(([en, zh, url]) => ({ en, zh, url: url || null })),
}));
const situations = SC.map((s, order) => ({ _id: s.id, order, icon: s.ic, topics: s.t, en: pair(s.en), zh: pair(s.zh) }));
const changelog = LOG.map(([date, en, zh]) => ({ date, en, zh }));

mkdirSync(out, { recursive: true });
const w = (n, v) => writeFileSync(`${out}/${n}.json`, JSON.stringify(v, null, 1) + '\n');
w('fields', fields); w('topics', topics); w('situations', situations); w('changelog', changelog);
mkdirSync('apps/web/src/i18n', { recursive: true });
writeFileSync('apps/web/src/i18n/strings.json', JSON.stringify(T, null, 1) + '\n');
writeFileSync('apps/web/src/icons.json', JSON.stringify(IC, null, 1) + '\n');
console.log({ fields: fields.length, topics: topics.length, situations: situations.length, things: topics.reduce((n, t) => n + t.things.en.length, 0) });
