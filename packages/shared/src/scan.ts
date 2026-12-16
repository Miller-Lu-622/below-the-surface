import type { Cue } from './schemas';

/** Longest label text we look at: a back-of-pack label is a few hundred characters. */
export const SCAN_MAX = 5000;

const HAN = /(\p{Script=Han}) +(?=\p{Script=Han})/gu;

/**
 * Label text as the cues expect it. OCR of Chinese puts spaces (and line breaks) between characters,
 * and packaging mixes full-width and half-width forms, so: NFKC (full-width → ASCII, ＧＢ → GB),
 * lower case, curly quotes straightened, runs of spaces and blank lines collapsed, and no gaps between
 * Chinese characters on the same line (line breaks stay: they are where the label's own lines end).
 */
export function normalizeLabel(raw: string): string {
  return raw
    .slice(0, SCAN_MAX)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[\s]*/g, '\n')
    .replace(HAN, '$1')
    .trim();
}

export interface ScanHit { topicId: string; cue: number; point: number | null; start: number; end: number; text: string }
/** One topic the label touches: the words that triggered it and the hidden points they lead to. */
export interface ScanMatch { topicId: string; words: string[]; points: number[]; hits: ScanHit[] }
export interface ScanResult { text: string; hits: ScanHit[]; matches: ScanMatch[] }

const compiled = new Map<string, RegExp>();
const compile = (re: string) => {
  let r = compiled.get(re);
  if (!r) compiled.set(re, (r = new RegExp(re, 'gi')));
  r.lastIndex = 0;
  return r;
};

/**
 * Match label text against every topic's cues. Topics are ranked by how many different cues hit,
 * then by where on the label the first one appears. Pure and synchronous, so it runs in the
 * browser on every keystroke and in tests without a DOM.
 */
export function scanLabel(raw: string, topics: { _id: string; cues: Cue[] }[]): ScanResult {
  const text = normalizeLabel(raw);
  const hits: ScanHit[] = [];
  if (text) {
    for (const t of topics) {
      t.cues.forEach((c, cue) => {
        for (const m of text.matchAll(compile(c.re))) {
          if (!m[0].trim()) continue;
          hits.push({ topicId: t._id, cue, point: c.point, start: m.index, end: m.index + m[0].length, text: m[0].trim() });
        }
      });
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);

  const by = new Map<string, ScanMatch>();
  for (const h of hits) {
    let m = by.get(h.topicId);
    if (!m) by.set(h.topicId, (m = { topicId: h.topicId, words: [], points: [], hits: [] }));
    m.hits.push(h);
    if (!m.words.includes(h.text)) m.words.push(h.text);
    if (h.point !== null && !m.points.includes(h.point)) m.points.push(h.point);
  }
  const distinct = (m: ScanMatch) => new Set(m.hits.map((h) => h.cue)).size;
  const matches = [...by.values()].sort((a, b) => distinct(b) - distinct(a) || a.hits[0].start - b.hits[0].start);
  return { text, hits, matches };
}

/** Non-overlapping [start, end) ranges to highlight, merged across topics. */
export function highlightRanges(hits: ScanHit[]): [number, number][] {
  const out: [number, number][] = [];
  for (const h of [...hits].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && h.start <= last[1]) last[1] = Math.max(last[1], h.end);
    else out.push([h.start, h.end]);
  }
  return out;
}
