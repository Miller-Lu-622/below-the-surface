import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLogger } from '@bts/shared/server';
import { loadSeed } from '../../content/src/seed';
import { buildApp } from '../src/app';
import { Indexer } from '../src/indexer';

const data = loadSeed('data/seed');

describe('search service', () => {
  it('is not ready until the index is built, then answers grouped queries', async () => {
    let calls = 0;
    const ix = new Indexer(async (etag) => (++calls > 1 && etag === 'v1' ? 'not-modified' : { version: 'v1', ...data }), createLogger('t'));
    const app = buildApp(ix);
    await request(app).get('/readyz').expect(503);
    await request(app).get('/?q=rice').expect(503);
    await ix.refresh();
    await request(app).get('/readyz').expect(200);
    const r = await request(app).get('/?q=rice&lang=en').expect(200);
    expect(r.body.groups[0].kind).toBe('thing');
    expect(r.body.groups[0].items[0].label).toBe('Rice');
    expect(await ix.refresh()).toBe(false); // conditional reload: nothing changed
  });
  it('validates input', async () => {
    const ix = new Indexer(async () => ({ version: 'v1', ...data }), createLogger('t'));
    await ix.refresh();
    await request(buildApp(ix)).get('/?q=x&lang=fr').expect(400);
  });
});
