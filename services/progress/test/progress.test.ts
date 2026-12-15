import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, visitorModel } from '../src/app';

let conn: mongoose.Connection;
let app: ReturnType<typeof buildApp>;
const a = randomUUID(), b = randomUUID();

beforeAll(async () => {
  conn = await mongoose.createConnection(process.env.MONGO_URL!, { dbName: `t_progress_${randomUUID().slice(0, 8)}` }).asPromise();
  app = buildApp({ Visitor: visitorModel(conn) });
});
afterAll(async () => { await conn.dropDatabase(); await conn.close(); });

describe('progress service', () => {
  it('starts empty for an unknown visitor', async () => {
    expect((await request(app).get(`/visitors/${a}`).expect(200)).body).toEqual({ id: a, seen: [], count: 0 });
  });
  it('records uncovered points idempotently', async () => {
    await request(app).post(`/visitors/${a}/seen`).send({ keys: ['nasal-rinse:0', 'nasal-rinse:1'] }).expect(200);
    const r = await request(app).post(`/visitors/${a}/seen`).send({ keys: ['nasal-rinse:0'] }).expect(200);
    expect(r.body.count).toBe(2);
  });
  it('rejects malformed ids and keys', async () => {
    await request(app).get('/visitors/not-a-uuid').expect(400);
    await request(app).post(`/visitors/${a}/seen`).send({ keys: ['<script>'] }).expect(400);
  });
  it('ranks the most uncovered points across visitors', async () => {
    await request(app).post(`/visitors/${b}/seen`).send({ keys: ['nasal-rinse:1'] }).expect(200);
    const top = (await request(app).get('/stats/top?limit=2').expect(200)).body;
    expect(top[0]).toEqual({ key: 'nasal-rinse:1', count: 2 });
    expect((await request(app).get('/stats/summary')).body).toEqual({ visitors: 2, uncovered: 3 });
  });
  it('forgets a visitor on request', async () => {
    await request(app).delete(`/visitors/${b}`).expect(204);
    expect((await request(app).get(`/visitors/${b}`)).body.count).toBe(0);
  });
});
