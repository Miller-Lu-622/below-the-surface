import MiniSearch from 'minisearch';
import { href } from './domain';
import type { Field, Lang, Situation, Topic } from './schemas';

/**
 * One search engine, two homes: the search microservice runs it over the content service's
 * snapshot, and the static web build runs the same code in the browser.
 */

export const KINDS = ['thing', 'situation', 'topic', 'field', 'standard'] as const;
export type Kind = (typeof KINDS)[number];

export interface SearchDoc { id: string; kind: Kind; label: string; sub: string; href: string; text: string }
export interface SearchHit { id: string; kind: Kind; label: string; sub: string; href: string; score: number }
export interface SearchGroup { kind: Kind; items: SearchHit[] }

const PER_GROUP: Record<Kind, number> = { thing: 6, situation: 5, topic: 6, field: 4, standard: 4 };
const CJK = /[㐀-鿿]/;

let segmenter: Intl.Segmenter | null = null;
try { segmenter = new Intl.Segmenter('zh', { granularity: 'word' }); } catch { /* fall back to whitespace */ }

/** Word segmentation for Chinese (no spaces), plus single characters so "米" finds "大米". */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const words = segmenter
    ? [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment)
    : text.split(/[\s\p{P}]+/u);
  for (const w of words) {
    if (!w) continue;
    out.push(w);
    if (CJK.test(w) && w.length > 1) for (const ch of w) if (CJK.test(ch)) out.push(ch);
  }
  return out;
}

export function searchDocs(data: { fields: Field[]; topics: Topic[]; situations: Situation[] }, lang: Lang): SearchDoc[] {
  const fieldName = new Map(data.fields.map((f) => [f._id, f[lang].title]));
  const docs: SearchDoc[] = [];
  for (const t of data.topics) {
    const x = t[lang];
    docs.push({ id: `topic:${t._id}`, kind: 'topic', label: x.title, sub: fieldName.get(t.field) ?? '', href: href.topic(t._id), text: x.summary });
    t.things[lang].forEach((k, i) =>
      docs.push({ id: `thing:${t._id}:${i}`, kind: 'thing', label: k, sub: x.title, href: href.topic(t._id), text: '' }));
    x.standards.forEach((s, i) =>
      docs.push({ id: `standard:${t._id}:${i}`, kind: 'standard', label: s.mark, sub: s.meaning, href: href.topic(t._id), text: s.meaning }));
  }
  for (const s of data.situations)
    docs.push({ id: `situation:${s._id}`, kind: 'situation', label: s[lang].title, sub: s[lang].description, href: href.situation(s._id), text: s[lang].description });
  for (const f of data.fields)
    docs.push({ id: `field:${f._id}`, kind: 'field', label: f[lang].title, sub: f[lang].description, href: href.field(f._id), text: f[lang].description });
  return docs;
}

export class SearchEngine {
  private ms: MiniSearch<SearchDoc>;
  private docs: SearchDoc[];

  constructor(docs: SearchDoc[]) {
    this.docs = docs;
    this.ms = new MiniSearch<SearchDoc>({
      fields: ['label', 'text'],
      storeFields: ['kind', 'label', 'sub', 'href'],
      tokenize,
      processTerm: (t) => t.toLowerCase(),
      searchOptions: {
        boost: { label: 4 },
        prefix: true,
        fuzzy: (term) => (term.length > 4 && !CJK.test(term) ? 0.2 : false),
        combineWith: 'AND',
      },
    });
    this.ms.addAll(docs);
  }

  get size() { return this.docs.length; }

  /** Grouped results in a fixed kind order; an empty query returns a few starting points. */
  search(q: string): SearchGroup[] {
    const query = q.trim();
    let hits: SearchHit[];
    if (!query) {
      const pick = (k: Kind, n: number, every = 1) => this.docs.filter((d) => d.kind === k).filter((_, i) => i % every === 0).slice(0, n);
      hits = [...pick('situation', 5), ...pick('thing', 6, 5)].map((d) => ({ ...strip(d), score: 0 }));
    } else {
      const lower = query.toLowerCase();
      hits = this.ms.search(query).map((r) => {
        const label = String(r.label);
        // exact and prefix label matches first, the way people expect a lookup to behave
        const bonus = label.toLowerCase() === lower ? 100 : label.toLowerCase().startsWith(lower) ? 20 : 0;
        return { id: r.id as string, kind: r.kind as Kind, label, sub: String(r.sub), href: String(r.href), score: r.score + bonus };
      });
      hits.sort((a, b) => b.score - a.score);
    }
    const seen = new Set<string>();
    hits = hits.filter((h) => { const k = h.kind + h.label + h.href; if (seen.has(k)) return false; seen.add(k); return true; });
    return KINDS.map((kind) => ({ kind, items: hits.filter((h) => h.kind === kind).slice(0, PER_GROUP[kind]) })).filter((g) => g.items.length);
  }
}

const strip = ({ id, kind, label, sub, href }: SearchDoc) => ({ id, kind, label, sub, href });
