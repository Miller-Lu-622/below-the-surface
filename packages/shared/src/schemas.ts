import { z } from 'zod';

/** The two languages every piece of content ships in. */
export const Lang = z.enum(['en', 'zh']);
export type Lang = z.infer<typeof Lang>;
export const LANGS: readonly Lang[] = ['en', 'zh'];

export const Slug = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase words joined by hyphens');

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const Pair = z.object({ title: z.string().min(1), description: z.string() });

export const Standard = z.object({
  mark: z.string().min(1),
  meaning: z.string(),
  verify: z.string(),
});

export const HiddenPoint = z.object({
  lead: z.string().min(1),
  text: z.string().min(1),
  critical: z.boolean().default(false),
});

const TopicBody = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  bottomLine: z.string().min(1),
  standards: z.array(Standard).min(1),
  hidden: z.array(HiddenPoint).min(1),
  why: z.array(z.object({ heading: z.string(), body: z.string() })),
});

export const Field = z.object({ _id: Slug, order: z.number().int().nonnegative(), en: Pair, zh: Pair });

/** What a source is: it tells the reader how much weight it carries. */
export const SourceKind = z.enum(['law', 'standard', 'regulator', 'health', 'research', 'body']);
export const Source = z.object({ en: z.string(), zh: z.string(), url: z.string().url().nullable(), kind: SourceKind });

/**
 * Evidence for one hidden point (same index as `hidden`, language-independent).
 * refs: indexes into `sources`. checked: the day the claim was compared with the source's
 * original text; null until someone has.
 */
export const Evidence = z.object({ refs: z.array(z.number().int().nonnegative()), checked: Day.nullable() });
export type EvidenceStatus = 'checked' | 'cited' | 'open';

/**
 * Label cue: wording printed on a product that this topic answers. `re` is a case-insensitive
 * regular expression matched against normalised label text (see normalizeLabel); `point` is the
 * hidden point that answers it, or null for the topic as a whole.
 */
export const Cue = z.object({ re: z.string().min(1), point: z.number().int().nonnegative().nullable() });
export type Cue = z.infer<typeof Cue>;

export const Topic = z.object({
  _id: Slug,
  field: Slug,
  order: z.number().int().nonnegative(),
  updated: Day,
  figure: z.string().nullable(),
  recent: z.boolean(),
  en: TopicBody,
  zh: TopicBody,
  things: z.object({ en: z.array(z.string().min(1)), zh: z.array(z.string().min(1)) }),
  sources: z.array(Source),
  evidence: z.array(Evidence),
  cues: z.array(Cue).default([]),
}).superRefine((t, ctx) => {
  const n = t.en.hidden.length;
  if (t.zh.hidden.length !== n) ctx.addIssue({ code: 'custom', path: ['zh', 'hidden'], message: 'en and zh need the same hidden points' });
  if (t.evidence.length !== n) ctx.addIssue({ code: 'custom', path: ['evidence'], message: `one evidence record per hidden point (${n})` });
  t.evidence.forEach((e, i) => {
    if (e.refs.some((r) => r >= t.sources.length)) ctx.addIssue({ code: 'custom', path: ['evidence', i, 'refs'], message: 'refers to a missing source' });
    if (e.checked && !e.refs.length) ctx.addIssue({ code: 'custom', path: ['evidence', i, 'checked'], message: 'checked against what? add a source' });
  });
  t.cues.forEach((c, i) => {
    if (c.point !== null && c.point >= n) ctx.addIssue({ code: 'custom', path: ['cues', i, 'point'], message: 'no such hidden point' });
    let re: RegExp | null = null;
    try { re = new RegExp(c.re, 'i'); } catch { ctx.addIssue({ code: 'custom', path: ['cues', i, 're'], message: 'not a valid regular expression' }); }
    if (re?.test('')) ctx.addIssue({ code: 'custom', path: ['cues', i, 're'], message: 'matches empty text' });
  });
});

/** Body accepted by the admin write API: the id comes from the URL. */
export const TopicInput = Topic.innerType().omit({ _id: true });

export const Situation = z.object({
  _id: Slug,
  order: z.number().int().nonnegative(),
  icon: z.string().min(1),
  topics: z.array(Slug).min(1),
  en: Pair,
  zh: Pair,
});

export const Snapshot = z.object({
  version: z.string(),
  fields: z.array(Field),
  topics: z.array(Topic),
  situations: z.array(Situation),
});

/** "topic-id:index" points at one hidden point of one topic. */
export const SeenKey = z.string().regex(/^[a-z0-9-]+:\d{1,3}$/);
export const VisitorId = z.string().uuid();

export type Standard = z.infer<typeof Standard>;
export type Source = z.infer<typeof Source>;
export type Evidence = z.infer<typeof Evidence>;
export type HiddenPoint = z.infer<typeof HiddenPoint>;
export type Field = z.infer<typeof Field>;
export type Topic = z.infer<typeof Topic>;
export type TopicInput = z.infer<typeof TopicInput>;
export type Situation = z.infer<typeof Situation>;
export type Snapshot = z.infer<typeof Snapshot>;
