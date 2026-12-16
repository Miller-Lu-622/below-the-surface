import { Router, type Express } from 'express';
import { z } from 'zod';
import { catalog, hiddenPool, Lang, neighbours, Slug, summarize, Topic, TopicInput } from '@bts/shared';
import { createApp, finalize, HttpError, notFound, requireRole, Subjects, type Bus } from '@bts/shared/server';
import type { Repo } from './repo';

const langQ = z.object({ lang: Lang.default('en') });

export function buildApp({ repo, bus, jwtSecret, ready = () => true }: { repo: Repo; bus: Bus; jwtSecret?: string; ready?: () => boolean }): Express {
  const app = createApp({ name: 'content' });
  const r = Router();

  /** Conditional GET: the content version doubles as a strong ETag. */
  const etag = async (req: any, res: any) => {
    const v = await repo.version();
    res.setHeader('ETag', `"${v}"`);
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    if (req.headers['if-none-match'] === `"${v}"`) { res.status(304).end(); return null; }
    return v;
  };

  r.get('/snapshot', async (req, res) => {
    const v = await etag(req, res);
    if (v === null) return;
    res.json(await repo.snapshot(v)); // reuse the version just computed for the ETag
  });

  r.get('/catalog', async (req, res) => {
    const v = await etag(req, res);
    if (v === null) return;
    res.json(catalog(await repo.snapshot(v)));
  });

  r.get('/fields/:id', async (req, res) => {
    const s = await repo.snapshot();
    const field = s.fields.find((f) => f._id === req.params.id);
    if (!field) throw notFound('No such field');
    res.json({ field, topics: s.topics.filter((t) => t.field === field._id).map(summarize) });
  });

  r.get('/topics', async (req, res) => {
    const q = z.object({ field: Slug.optional(), recent: z.enum(['true', 'false']).optional() }).parse(req.query);
    const s = await repo.snapshot();
    res.json(s.topics.filter((t) => (!q.field || t.field === q.field) && (!q.recent || String(t.recent) === q.recent)).map(summarize));
  });

  r.get('/topics/:id', async (req, res) => {
    const topic = await repo.topic(Slug.parse(req.params.id));
    if (!topic) throw notFound('No such topic');
    const s = await repo.snapshot();
    res.json({ topic, ...neighbours(s.topics, topic) });
  });

  r.get('/situations/:id', async (req, res) => {
    const sit = await repo.situation(Slug.parse(req.params.id));
    if (!sit) throw notFound('No such situation');
    const { docs, ...situation } = sit;
    res.json({ situation, topics: docs.map(summarize) });
  });

  r.get('/things', async (req, res) => {
    const { lang } = langQ.parse(req.query);
    res.json(await repo.things(lang));
  });

  r.get('/standards', async (req, res) => {
    const { lang, q } = langQ.extend({ q: z.string().max(80).optional() }).parse(req.query);
    res.json(await repo.standards(lang, q));
  });

  /** Flat list of every hidden point; the gateway's Discover endpoint draws from it. */
  r.get('/hidden', async (req, res) => {
    const { lang } = langQ.parse(req.query);
    res.json(hiddenPool((await repo.snapshot()).topics, lang));
  });

  /* ---------- writes (admin / editor JWT) ---------- */
  const write = requireRole(jwtSecret, 'admin', 'editor');

  r.put('/topics/:id', write, async (req, res) => {
    const id = Slug.parse(req.params.id);
    const topic = Topic.parse({ ...TopicInput.parse(req.body), _id: id });
    const out = await repo.upsertTopic(topic);
    if (!out.ok) throw new HttpError(422, out.reason);
    const version = await repo.version();
    await bus.publish(Subjects.topicUpserted, { id, version, at: new Date().toISOString() });
    res.status(out.created ? 201 : 200).json({ id, version, created: out.created });
  });

  r.delete('/topics/:id', requireRole(jwtSecret, 'admin'), async (req, res) => {
    const id = Slug.parse(req.params.id);
    if (!(await repo.deleteTopic(id))) throw notFound('No such topic');
    const version = await repo.version();
    await bus.publish(Subjects.topicDeleted, { id, version, at: new Date().toISOString() });
    res.status(204).end();
  });

  app.use(r);
  return finalize(app, ready);
}
