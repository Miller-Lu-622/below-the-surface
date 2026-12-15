import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { thingsOf } from '@bts/shared';
import { MemoryBus, mintToken } from '@bts/shared/server';
import { buildApp } from '../src/app';
import { models } from '../src/models';
import { repo } from '../src/repo';
import { loadSeed } from '../src/seed';

const SECRET = 'test-secret-that-is-long-enough-123456';
const data = loadSeed('data/seed');
const bus = new MemoryBus();
let conn: mongoose.Connection;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  conn = await mongoose.createConnection(process.env.MONGO_URL!, { dbName: `t_content_${randomUUID().slice(0, 8)}` }).asPromise();
  const r = repo(models(conn));
  await r.replaceAll(data);
  app = buildApp({ repo: r, bus, jwtSecret: SECRET });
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
    const viewer = await mintToken(SECRET, 'u', 'editor');
    await request(app).delete('/topics/honey-tea').set('Authorization', `Bearer ${viewer}`).expect(403);
  });
  it('validates the body', async () => {
    const t = await mintToken(SECRET, 'u', 'editor');
    const r = await request(app).put('/topics/new-one').set('Authorization', `Bearer ${t}`).send({ field: 'food' }).expect(400);
    expect(r.body.issues.length).toBeGreaterThan(0);
  });
  it('creates a topic, bumps the version and publishes an event', async () => {
    const before = (await request(app).get('/catalog')).headers.etag;
    const t = await mintToken(SECRET, 'u', 'editor');
    await request(app).put('/topics/honey-tea-2').set('Authorization', `Bearer ${t}`).send({ ...topic(), order: 99 }).expect(201);
    expect(bus.published.at(-1)).toMatchObject({ subject: 'content.topic.upserted', data: { id: 'honey-tea-2' } });
    expect((await request(app).get('/catalog')).headers.etag).not.toBe(before);
  });
  it('lets an admin delete it, and publishes that too', async () => {
    const t = await mintToken(SECRET, 'u', 'admin');
    await request(app).delete('/topics/honey-tea-2').set('Authorization', `Bearer ${t}`).expect(204);
    expect(bus.published.at(-1)!.subject).toBe('content.topic.deleted');
  });
});
