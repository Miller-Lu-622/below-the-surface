import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { thingsOf } from '@bts/shared';
import { MemoryBus, testKeys } from '@bts/shared/server';
import { buildApp } from '../src/app';
import { models } from '../src/models';
import { repo } from '../src/repo';
import { loadSeed } from '../src/seed';

const keys = await testKeys();
const data = loadSeed('data/seed');
const bus = new MemoryBus();
let conn: mongoose.Connection;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  conn = await mongoose.createConnection(process.env.MONGO_URL!, { dbName: `t_content_${randomUUID().slice(0, 8)}` }).asPromise();
  const r = repo(models(conn));
  await r.replaceAll(data);
  app = buildApp({ repo: r, bus, verifier: keys.verifier });
});
afterAll(async () => { await conn.dropDatabase(); await conn.close(); });

describe('content service: reads', () => {
  it('serves the catalog with an ETag and honours If-None-Match', async () => {
    const a = await request(app).get('/catalog').expect(200);
    expect(a.body.topics).toHaveLength(data.topics.length);
    await request(app).get('/catalog').set('If-None-Match', a.headers.etag).expect(304);
  });
  it('returns a topic with its neighbours, and 404s cleanly', async () => {
    const r = await request(app).get('/topics/nasal-rinse').expect(200);
    expect(r.body.topic.en.hidden.length).toBeGreaterThan(0);
    expect(r.body).toHaveProperty('prev');
    await request(app).get('/topics/nope').expect(404);
    await request(app).get('/topics/NOT_A_SLUG').expect(400);
  });
  it('joins a situation to its topics in order ($lookup)', async () => {
    const r = await request(app).get('/situations/new-home').expect(200);
    expect(r.body.topics.map((t: any) => t._id)).toEqual(data.situations.find((s) => s._id === 'new-home')!.topics);
  });
  it('things aggregation matches the shared reference implementation', async () => {
    for (const lang of ['en', 'zh'] as const) {
      const r = await request(app).get(`/things?lang=${lang}`).expect(200);
      expect(new Set(r.body.map((x: any) => x.thing + x.topicId))).toEqual(new Set(thingsOf(data.topics, lang).map((x) => x.thing + x.topicId)));
    }
  });
  it('filters standards and joins the field name', async () => {
    const r = await request(app).get('/standards?lang=en&q=UV400').expect(200);
    expect(r.body[0]).toMatchObject({ topicId: 'eyewear', fieldTitle: expect.any(String) });
  });
});

describe('content service: writes', () => {
  const topic = () => { const { _id, ...rest } = structuredClone(data.topics.find((t) => t._id === 'honey-tea')!); return rest; };

  it('rejects anonymous and under-privileged writes', async () => {
    await request(app).put('/topics/new-one').send(topic()).expect(401);
    const viewer = await keys.token('editor');
    await request(app).delete('/topics/honey-tea').set('Authorization', `Bearer ${viewer}`).expect(403);
    const forged = await (await testKeys()).token('admin'); // signed by a key the service doesn't trust
    await request(app).put('/topics/honey-tea').set('Authorization', `Bearer ${forged}`).send(topic()).expect(401);
  });
  it('validates the body', async () => {
    const t = await keys.token('editor');
    const r = await request(app).put('/topics/new-one').set('Authorization', `Bearer ${t}`).send({ field: 'food' }).expect(400);
    expect(r.body.issues.length).toBeGreaterThan(0);
  });
  it('creates a topic, bumps the version and publishes an event', async () => {
    const before = (await request(app).get('/catalog')).headers.etag;
    const t = await keys.token('editor');
    await request(app).put('/topics/honey-tea-2').set('Authorization', `Bearer ${t}`).send({ ...topic(), order: 99 }).expect(201);
    expect(bus.published.at(-1)).toMatchObject({ subject: 'content.topic.upserted', data: { id: 'honey-tea-2' } });
    expect((await request(app).get('/catalog')).headers.etag).not.toBe(before);
  });
  it('lets an admin delete it, and publishes that too', async () => {
    const t = await keys.token('admin');
    await request(app).delete('/topics/honey-tea-2').set('Authorization', `Bearer ${t}`).expect(204);
    expect(bus.published.at(-1)!.subject).toBe('content.topic.deleted');
  });
});

describe('content service: revisions', () => {
  const auth = async (role: 'admin' | 'editor' = 'editor', who = `${role}@example.com`) => `Bearer ${await keys.token(role, who)}`;
  const body = async () => { const { _id, ...rest } = (await request(app).get('/topics/nasal-rinse')).body.topic; return rest; };

  it('records who changed what, starting from the seeded version', async () => {
    const start = await request(app).get('/topics/nasal-rinse').expect(200);
    expect(start.body.rev).toBe(0);
    const b = await body();
    b.en.title = 'Nasal rinsing: water first';
    const r = await request(app).put('/topics/nasal-rinse?note=' + encodeURIComponent('标题更短')).set('Authorization', await auth('editor', 'ed@example.com')).set('If-Match', '"0"').send(b).expect(200);
    expect(r.body).toMatchObject({ rev: 1, changed: ['en.title'] });
    expect(r.headers.etag).toBe('"1"');
    expect(bus.published.at(-1)!.data).toMatchObject({ id: 'nasal-rinse', rev: 1, by: 'ed@example.com' });

    const list = await request(app).get('/topics/nasal-rinse/revisions').set('Authorization', await auth()).expect(200);
    expect(list.body.map((x: any) => [x.rev, x.action])).toEqual([[1, 'update'], [0, 'seed']]);
    expect(list.body[0]).toMatchObject({ note: '标题更短', by: { sub: 'ed@example.com', role: 'editor' } });
    const one = await request(app).get('/topics/nasal-rinse/revisions/1').set('Authorization', await auth()).expect(200);
    expect(one.body.changes).toEqual([{ path: 'en.title', before: data.topics.find((t) => t._id === 'nasal-rinse')!.en.title, after: 'Nasal rinsing: water first' }]);
  });
  it('refuses a save based on an old revision (412) and says who saved since', async () => {
    const b = await body();
    b.zh.title = '别人的修改';
    const r = await request(app).put('/topics/nasal-rinse').set('Authorization', await auth()).set('If-Match', '0').send(b).expect(412);
    expect(r.body.details.latest).toMatchObject({ rev: 1, by: { sub: 'ed@example.com' } });
  });
  it('lets only one of two simultaneous saves on the same base win', async () => {
    const b1 = await body(), b2 = await body();
    b1.en.summary += ' (a)';
    b2.en.summary += ' (b)';
    const [x, y] = await Promise.all([auth(), auth()]).then(([t1, t2]) => Promise.all([
      request(app).put('/topics/nasal-rinse').set('Authorization', t1).set('If-Match', '1').send(b1),
      request(app).put('/topics/nasal-rinse').set('Authorization', t2).set('If-Match', '1').send(b2),
    ]));
    // the loser is refused either way: 409 if the inserts raced, 412 if it read after the winner saved
    const [won, lost] = [x, y].sort((a, b) => a.status - b.status);
    expect(won.status).toBe(200);
    expect([409, 412]).toContain(lost.status);
    expect((await request(app).get('/topics/nasal-rinse')).body.rev).toBe(2);
  });
  it('treats an identical save as a no-op', async () => {
    const r = await request(app).put('/topics/nasal-rinse').set('Authorization', await auth()).send(await body()).expect(200);
    expect(r.body).toMatchObject({ unchanged: true, rev: 2 });
  });
  it('restores an old version as a new revision, never rewriting history', async () => {
    const r = await request(app).post('/topics/nasal-rinse/revisions/0/restore').set('Authorization', await auth()).expect(200);
    expect(r.body.rev).toBe(3);
    const now = await request(app).get('/topics/nasal-rinse').expect(200);
    expect(now.body.topic.en.title).toBe(data.topics.find((t) => t._id === 'nasal-rinse')!.en.title);
    const list = await request(app).get('/topics/nasal-rinse/revisions').set('Authorization', await auth()).expect(200);
    expect(list.body[0]).toMatchObject({ rev: 3, action: 'restore', note: 'Restored r0' });
    expect(list.body).toHaveLength(4);
  });
  it('keeps history private to editors and shows a site-wide log', async () => {
    await request(app).get('/topics/nasal-rinse/revisions').expect(401);
    const log = await request(app).get('/revisions?limit=5').set('Authorization', await auth()).expect(200);
    expect(log.body[0]).toMatchObject({ topicId: 'nasal-rinse', rev: 3 });
    expect(log.body[0]).not.toHaveProperty('doc');
  });
  it('records a reseed that overwrites an edited topic', async () => {
    const b = await body();
    b.en.bottomLine = 'Edited, then reseeded';
    await request(app).put('/topics/nasal-rinse').set('Authorization', await auth()).send(b).expect(200);
    await repo(models(conn)).replaceAll(data);
    const list = await request(app).get('/topics/nasal-rinse/revisions').set('Authorization', await auth()).expect(200);
    expect(list.body[0]).toMatchObject({ action: 'seed', note: 'Reseeded', changed: ['en.bottomLine'] });
  });
});
