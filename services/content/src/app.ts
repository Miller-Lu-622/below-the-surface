import { Router, type Express } from 'express';
import { z } from 'zod';
import { catalog, diff, hiddenPool, Lang, neighbours, Slug, summarize, Topic, TopicInput } from '@bts/shared';
import { createApp, finalize, HttpError, notFound, requireRole, Subjects, type Actor, type Bus, type Verifier } from '@bts/shared/server';
import type { Repo, SaveResult } from './repo';

const langQ = z.object({ lang: Lang.default('en') });

export function buildApp({ repo, bus, verifier, ready = () => true }: { repo: Repo; bus: Bus; verifier?: Verifier; ready?: () => boolean }): Express {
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
    const [s, latest] = await Promise.all([repo.snapshot(), repo.latest(topic._id)]);
    res.json({ topic, rev: latest?.rev ?? 0, ...neighbours(s.topics, topic) });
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

  /* ---------- writes and history (editor / admin token) ---------- */
  const editor = requireRole(verifier, 'admin', 'editor');
  const admin = requireRole(verifier, 'admin');
  const Note = z.string().trim().max(200).default('');
  /** If-Match carries the revision the editor started from: `"3"`, `3` or `W/"3"`. */
  const expected = (req: any) => {
    const h = req.headers['if-match'] as string | undefined;
    if (h === undefined || h === '*') return undefined;
    const n = Number(h.replace(/^W\//, '').replace(/"/g, ''));
    if (!Number.isInteger(n) || n < 0) throw new HttpError(400, 'If-Match must be a revision number');
    return n;
  };
  const answer = async (res: any, id: string, out: SaveResult, deleted = false) => {
    if (!out.ok) throw new HttpError(out.status, out.reason, out.latest ? { latest: out.latest } : undefined);
    const version = await repo.version();
    if (!out.unchanged) {
      const by = (res.locals.user as Actor).sub;
      await bus.publish(deleted ? Subjects.topicDeleted : Subjects.topicUpserted, { id, version, rev: out.rev, by, at: new Date().toISOString() });
    }
    if (deleted) return res.status(204).end();
    res.setHeader('ETag', `"${out.rev}"`);
    res.status(out.created ? 201 : 200).json({ id, version, rev: out.rev, created: out.created, unchanged: !!out.unchanged, changed: out.changed });
  };

  r.put('/topics/:id', editor, async (req, res) => {
    const id = Slug.parse(req.params.id);
    const topic = Topic.parse({ ...TopicInput.parse(req.body), _id: id });
    const { note } = z.object({ note: Note }).parse(req.query);
    await answer(res, id, await repo.save(id, topic, { by: res.locals.user, action: 'update', note, expectRev: expected(req) }));
  });

  r.delete('/topics/:id', admin, async (req, res) => {
    const id = Slug.parse(req.params.id);
    const { note } = z.object({ note: Note }).parse(req.query);
    await answer(res, id, await repo.save(id, null, { by: res.locals.user, action: 'delete', note, expectRev: expected(req) }), true);
  });

  r.get('/topics/:id/revisions', editor, async (req, res) => {
    res.json(await repo.revisions(Slug.parse(req.params.id)));
  });

  /** One revision, with what it changed compared with the revision before it. */
  r.get('/topics/:id/revisions/:rev', editor, async (req, res) => {
    const id = Slug.parse(req.params.id);
    const rev = z.coerce.number().int().nonnegative().parse(req.params.rev);
    const [cur, prev] = await Promise.all([repo.revision(id, rev), rev > 0 ? repo.revision(id, rev - 1) : null]);
    if (!cur) throw notFound('No such revision');
    res.json({ revision: cur, changes: diff(prev?.doc ?? null, cur.doc) });
  });

  /** Bring an old version back as a new revision; history is never rewritten. */
  r.post('/topics/:id/revisions/:rev/restore', editor, async (req, res) => {
    const id = Slug.parse(req.params.id);
    const rev = z.coerce.number().int().nonnegative().parse(req.params.rev);
    const old = await repo.revision(id, rev);
    if (!old?.doc) throw notFound('Nothing to restore at that revision');
    const { note } = z.object({ note: Note }).parse(req.query);
    const topic = Topic.parse(old.doc); // the schema may have moved on since; restoring must still pass it
    await answer(res, id, await repo.save(id, topic, { by: res.locals.user, action: 'restore', note: note || `Restored r${rev}`, expectRev: expected(req) }));
  });

  r.get('/revisions', editor, async (req, res) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }).parse(req.query);
    res.json(await repo.log(limit));
  });

  app.use(r);
  return finalize(app, ready);
}
