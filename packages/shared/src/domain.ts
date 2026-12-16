import type { Cue, Evidence, EvidenceStatus, Field, Lang, Situation, Snapshot, Topic } from './schemas';

/** Pure read-model logic shared by the services and the static (no-backend) web build. */

export const href = {
  home: '/',
  field: (id: string) => `/fields/${id}`,
  topic: (id: string) => `/topics/${id}`,
  situation: (id: string) => `/situations/${id}`,
} as const;

export function readMinutes(t: Topic, lang: Lang): number {
  const x = t[lang];
  const text = [
    x.title, x.summary, x.bottomLine,
    ...x.standards.flatMap((s) => [s.mark, s.meaning, s.verify]),
    ...x.hidden.flatMap((h) => [h.lead, h.text]),
    ...x.why.flatMap((w) => [w.heading, w.body]),
  ].join(' ');
  return Math.max(2, Math.round(lang === 'zh' ? text.length / 400 : text.split(/\s+/).length / 220));
}

/* ---------- evidence ---------- */

export const statusOf = (e: Evidence | undefined): EvidenceStatus => (e?.checked ? 'checked' : e?.refs.length ? 'cited' : 'open');

export interface EvidenceTally { checked: number; cited: number; open: number; lastChecked: string | null }
export function tally(evidence: Evidence[]): EvidenceTally {
  const out: EvidenceTally = { checked: 0, cited: 0, open: 0, lastChecked: null };
  for (const e of evidence) {
    out[statusOf(e)]++;
    if (e.checked && (!out.lastChecked || e.checked > out.lastChecked)) out.lastChecked = e.checked;
  }
  return out;
}

export interface TopicCard {
  title: string;
  summary: string;
  marks: string[];
  hiddenCount: number;
  criticalCount: number;
  teaser: string;
  minutes: number;
}
export interface TopicSummary {
  _id: string;
  field: string;
  order: number;
  updated: string;
  recent: boolean;
  evidence: EvidenceTally;
  cues: Cue[];
  en: TopicCard;
  zh: TopicCard;
}

export function summarize(t: Topic): TopicSummary {
  const card = (lang: Lang): TopicCard => {
    const x = t[lang];
    return {
      title: x.title,
      summary: x.summary,
      marks: x.standards.slice(0, 4).map((s) => s.mark),
      hiddenCount: x.hidden.length,
      criticalCount: x.hidden.filter((h) => h.critical).length,
      teaser: (x.hidden.find((h) => h.critical) ?? x.hidden[0]).lead,
      minutes: readMinutes(t, lang),
    };
  };
  return { _id: t._id, field: t.field, order: t.order, updated: t.updated, recent: t.recent, evidence: tally(t.evidence), cues: t.cues, en: card('en'), zh: card('zh') };
}

export interface Catalog {
  version: string;
  fields: Field[];
  situations: Situation[];
  topics: TopicSummary[];
  totals: { topics: number; standards: Record<Lang, number>; hidden: Record<Lang, number>; evidence: EvidenceTally };
}

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

export function catalog(s: Snapshot): Catalog {
  const topics = [...s.topics].sort(byOrder);
  const sum = (lang: Lang, k: 'standards' | 'hidden') => topics.reduce((n, t) => n + t[lang][k].length, 0);
  return {
    version: s.version,
    fields: [...s.fields].sort(byOrder),
    situations: [...s.situations].sort(byOrder),
    topics: topics.map(summarize),
    totals: {
      topics: topics.length,
      standards: { en: sum('en', 'standards'), zh: sum('zh', 'standards') },
      hidden: { en: sum('en', 'hidden'), zh: sum('zh', 'hidden') },
      evidence: tally(topics.flatMap((t) => t.evidence)),
    },
  };
}

export interface Neighbours {
  prev: { _id: string; en: string; zh: string } | null;
  next: { _id: string; en: string; zh: string } | null;
}
export function neighbours(topics: Pick<Topic, '_id' | 'field' | 'order' | 'en' | 'zh'>[], t: Pick<Topic, '_id' | 'field'>): Neighbours {
  const sib = topics.filter((o) => o.field === t.field).sort(byOrder);
  const i = sib.findIndex((o) => o._id === t._id);
  const pick = (o?: (typeof sib)[number]) => (o ? { _id: o._id, en: o.en.title, zh: o.zh.title } : null);
  return { prev: pick(sib[i - 1]), next: pick(sib[i + 1]) };
}

/* ---------- things A–Z ---------- */

export interface ThingRow { thing: string; topicId: string; topicTitle: string }

let zhCollator: Intl.Collator | null = null;
try { zhCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin'); } catch { /* older engines */ }
export const collatorFor = (lang: Lang) => (lang === 'zh' && zhCollator ? zhCollator : new Intl.Collator('en'));

/** First character of each pinyin initial, in collation order; maps a Chinese word to its A–Z bucket. */
const PY = '阿八嚓哒妸发旮哈讥咔垃痳拏噢妑七呥扨它穵夕丫帀';
const PYL = 'ABCDEFGHJKLMNOPQRSTWXYZ';

export function initialOf(word: string, lang: Lang): string {
  const c = word.trim()[0] ?? '#';
  if (/[a-z]/i.test(c)) return c.normalize('NFD')[0].toUpperCase();
  if (/[0-9]/.test(c)) return '#';
  if (lang === 'zh' && zhCollator) {
    let k = -1;
    for (let i = 0; i < PY.length; i++) if (zhCollator.compare(c, PY[i]) >= 0) k = i;
    return k < 0 ? '#' : PYL[k];
  }
  return '#';
}

export function thingsOf(topics: Topic[], lang: Lang): ThingRow[] {
  const coll = collatorFor(lang);
  return topics
    .flatMap((t) => t.things[lang].map((thing) => ({ thing, topicId: t._id, topicTitle: t[lang].title })))
    .sort((a, b) => coll.compare(a.thing, b.thing) || a.topicId.localeCompare(b.topicId));
}

export function groupByInitial<T extends { thing: string }>(rows: T[], lang: Lang): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const g = initialOf(r.thing, lang);
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  return [...groups].sort(([a], [b]) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)));
}

/* ---------- standards index ---------- */

export interface StandardRow { mark: string; meaning: string; verify: string; topicId: string; topicTitle: string; field: string }

export function standardsOf(topics: Topic[], lang: Lang, q = ''): StandardRow[] {
  const needle = q.trim().toLowerCase();
  return [...topics]
    .sort(byOrder)
    .flatMap((t) => t[lang].standards.map((s) => ({ ...s, topicId: t._id, topicTitle: t[lang].title, field: t.field })))
    .filter((r) => !needle || `${r.mark} ${r.meaning} ${r.topicTitle}`.toLowerCase().includes(needle));
}

/* ---------- discover: one hidden point at a time ---------- */

export interface HiddenRow { key: string; topicId: string; field: string; topicTitle: string; index: number; lead: string; text: string; critical: boolean; status: EvidenceStatus }

export function hiddenPool(topics: Topic[], lang: Lang): HiddenRow[] {
  return [...topics].sort(byOrder).flatMap((t) =>
    t[lang].hidden.map((h, index) => ({ key: `${t._id}:${index}`, topicId: t._id, field: t.field, topicTitle: t[lang].title, index, ...h, status: statusOf(t.evidence[index]) })),
  );
}

/** Prefer critical points the reader hasn't seen, then any unseen, then anything; never repeat `avoid`. */
export function pickDiscover(pool: HiddenRow[], seen: ReadonlySet<string>, avoid?: string, rng: () => number = Math.random): HiddenRow | null {
  const ok = (r: HiddenRow) => r.key !== avoid;
  const tiers = [pool.filter((r) => r.critical && !seen.has(r.key) && ok(r)), pool.filter((r) => !seen.has(r.key) && ok(r)), pool.filter(ok)];
  const tier = tiers.find((t) => t.length) ?? pool;
  return tier.length ? tier[Math.floor(rng() * tier.length)] : null;
}

/* ---------- revisions (the content service's audit log) ---------- */
export type RevisionAction = 'seed' | 'create' | 'update' | 'restore' | 'delete';
/** One saved change to a topic. `rev` counts per topic from 0 (the content as seeded). */
export interface RevisionMeta {
  topicId: string;
  rev: number;
  at: string;
  by: { sub: string; name: string; role: string };
  action: RevisionAction;
  note: string;
  /** Areas touched, e.g. ["en.hidden", "evidence"]. */
  changed: string[];
}
export interface Revision extends RevisionMeta { doc: Topic | null }
