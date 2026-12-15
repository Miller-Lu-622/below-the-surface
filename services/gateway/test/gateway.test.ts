import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hiddenPool } from '@bts/shared';
import { MemoryBus } from '@bts/shared/server';
import { loadSeed } from '../../content/src/seed';
import { buildApp } from '../src/app';

const pool = hiddenPool(loadSeed('data/seed').topics, 'en');
const visitor = randomUUID();
const servers: any[] = [];
let progressUp = true;
let contentHits = 0;
const listen = (app: express.Express) => new Promise<string>((r) => { const s = app.listen(0, () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)); servers.push(s); });

let gw: express.Express;
const bus = new MemoryBus();

beforeAll(async () => {
  const content = express();
  content.get('/hidden', (_q, s) => { contentHits++; s.json(pool); });
  content.get('/readyz', (_q, s) => { s.json({}); });
  content.get('/catalog', (req, s) => { s.json({ echoedRequestId: req.headers['x-request-id'] }); });
  const progress = express();
  progress.use((_q, s, n) => (progressUp ? n() : s.status(500).end()));
  progress.get('/visitors/:id', (_q, s) => { s.json({ seen: pool.slice(0, pool.length - 1).map((p) => p.key) }); });
  progress.get('/stats/top', (_q, s) => { s.json([{ key: pool[0].key, count: 7 }, { key: 'gone:0', count: 1 }]); });
  progress.get('/readyz', (_q, s) => { s.json({}); });
  gw = buildApp({ up: { content: await listen(content), search: 'http://127.0.0.1:9', progress: await listen(progress) }, bus });
});
afterAll(() => servers.forEach((s) => s.close()));

describe('gateway', () => {
  it('proxies to services and propagates the request id', async () => {
    const r = await request(gw).get('/api/content/catalog').set('x-request-id', 'abc-123').expect(200);
    expect(r.body.echoedRequestId).toBe('abc-123');
  });
  it('turns an unreachable service into a clean 502', async () => {
    expect((await request(gw).get('/api/search?q=x').expect(502)).body.error).toMatch(/search/);
  });
  it('composes discover from content + progress, skipping what the visitor has seen', async () => {
    const r = await request(gw).get(`/api/discover?visitor=${visitor}`).expect(200);
    expect(r.body.point.key).toBe(pool.at(-1)!.key);
    expect(r.body).toMatchObject({ seen: pool.length - 1, total: pool.length });
  });
  it('caches the hidden pool and drops the cache on content events', async () => {
    const before = contentHits;
    await request(gw).get('/api/discover').expect(200);
    expect(contentHits).toBe(before);
    await bus.publish('content.topic.upserted', { id: 'x' });
    await request(gw).get('/api/discover').expect(200);
    expect(contentHits).toBe(before + 1);
  });
  it('degrades instead of failing when progress is down', async () => {
    progressUp = false;
    const r = await request(gw).get(`/api/discover?visitor=${visitor}`).expect(200);
    expect(r.body.degraded).toEqual(['progress']);
    progressUp = true;
  });
  it('joins insights to content and drops stale keys', async () => {
    const r = await request(gw).get('/api/insights/top').expect(200);
    expect(r.body.items).toEqual([expect.objectContaining({ key: pool[0].key, count: 7, lead: pool[0].lead })]);
  });
  it('reports per-service health', async () => {
    const r = await request(gw).get('/api/health').expect(503);
    expect(r.body.services).toMatchObject({ content: { status: 'up' }, search: { status: 'down' } });
  });
  it('serves the OpenAPI spec', async () => {
    expect((await request(gw).get('/api/openapi.json').expect(200)).body.openapi).toBe('3.1.0');
  });
});
