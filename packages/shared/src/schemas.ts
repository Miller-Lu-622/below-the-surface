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
  sources: z.array(z.object({ en: z.string(), zh: z.string(), url: z.string().url().nullable() })),
});

/** Body accepted by the admin write API: the id comes from the URL. */
export const TopicInput = Topic.omit({ _id: true });

export const Situation = z.object({
  _id: Slug,
  order: z.number().int().nonnegative(),
  icon: z.string().min(1),
  topics: z.array(Slug).min(1),
  en: Pair,
  zh: Pair,
});

export const ChangelogEntry = z.object({ date: Day, en: z.string(), zh: z.string() });

export const Snapshot = z.object({
  version: z.string(),
  fields: z.array(Field),
  topics: z.array(Topic),
  situations: z.array(Situation),
  changelog: z.array(ChangelogEntry),
});

/** "topic-id:index" points at one hidden point of one topic. */
export const SeenKey = z.string().regex(/^[a-z0-9-]+:\d{1,3}$/);
export const VisitorId = z.string().uuid();

export type Standard = z.infer<typeof Standard>;
export type HiddenPoint = z.infer<typeof HiddenPoint>;
export type Field = z.infer<typeof Field>;
export type Topic = z.infer<typeof Topic>;
export type TopicInput = z.infer<typeof TopicInput>;
export type Situation = z.infer<typeof Situation>;
export type ChangelogEntry = z.infer<typeof ChangelogEntry>;
export type Snapshot = z.infer<typeof Snapshot>;
