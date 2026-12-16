import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localVerifier, verifyToken } from '@bts/shared/server';
import { buildApp } from '../src/app';
import { models } from '../src/models';
import { hashPassword, verifyPassword } from '../src/passwords';
import { loadKeys, MAX_FAILED, userStore } from '../src/users';

const PW = 'correct horse battery';
let conn: mongoose.Connection;
let app: ReturnType<typeof buildApp>;
let m: ReturnType<typeof models>;

beforeAll(async () => {
  conn = await mongoose.createConnection(process.env.MONGO_URL!, { dbName: `t_identity_${randomUUID().slice(0, 8)}` }).asPromise();
  m = models(conn);
  const users = userStore(m);
  await users.create({ email: 'Admin@Example.com', name: 'Ada', role: 'admin', password: PW });
  await users.create({ email: 'ed@example.com', name: 'Ed', role: 'editor', password: PW });
  const { signer, publicKeys } = await loadKeys(m);
  app = buildApp({ users, signer, publicKeys });
});
afterAll(async () => { await conn.dropDatabase(); await conn.close(); });

const login = (email: string, password = PW) => request(app).post('/login').send({ email, password });
const bearer = async (email: string) => `Bearer ${(await login(email).expect(200)).body.token}`;

describe('passwords', () => {
  it('hashes with scrypt and a fresh salt each time', async () => {
    const a = await hashPassword(PW), b = await hashPassword(PW);
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword('wrong password!!', a)).toBe(false);
  });
});

describe('identity service', () => {
  it('logs in (email is case-insensitive) and the token verifies against the published JWKS', async () => {
    const r = await login('ADMIN@example.com').expect(200);
    expect(r.body.user).toEqual(expect.objectContaining({ email: 'admin@example.com', role: 'admin', name: 'Ada' }));
    expect(r.body.user).not.toHaveProperty('passwordHash');
    expect(r.headers['cache-control']).toBe('no-store');
    const jwks = await request(app).get('/.well-known/jwks.json').expect(200);
    expect(jwks.body.keys[0]).not.toHaveProperty('d'); // public half only
    expect(await verifyToken(localVerifier(jwks.body.keys), r.body.token)).toEqual({ sub: 'admin@example.com', role: 'admin', name: 'Ada' });
  });
  it('gives the same answer for an unknown email and a wrong password', async () => {
    const a = await login('nobody@example.com').expect(401);
    const b = await login('ed@example.com', 'not the password').expect(401);
    expect(a.body.error).toBe(b.body.error);
  });
  it('locks an account after repeated failures, even for the right password', async () => {
    await m.User.updateOne({ _id: 'ed@example.com' }, { $set: { failed: 0, lockedUntil: null } });
    for (let i = 0; i < MAX_FAILED; i++) await login('ed@example.com', 'wrong wrong wrong').expect(401);
    const r = await login('ed@example.com').expect(429);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    await m.User.updateOne({ _id: 'ed@example.com' }, { $set: { lockedUntil: null } });
    await login('ed@example.com').expect(200);
  });
  it('keeps user management to admins and validates passwords', async () => {
    const ed = await bearer('ed@example.com');
    await request(app).get('/users').set('Authorization', ed).expect(403);
    await request(app).get('/users').expect(401);
    const admin = await bearer('admin@example.com');
    await request(app).post('/users').set('Authorization', admin).send({ email: 'new@example.com', name: 'New', role: 'editor', password: 'short' }).expect(400);
    await request(app).post('/users').set('Authorization', admin).send({ email: 'new@example.com', name: 'New', role: 'editor', password: 'long enough password' }).expect(201);
    await request(app).post('/users').set('Authorization', admin).send({ email: 'NEW@example.com', name: 'Dup', role: 'editor', password: 'long enough password' }).expect(409);
    const list = await request(app).get('/users').set('Authorization', admin).expect(200);
    expect(list.body.map((u: any) => u.email)).toContain('new@example.com');
  });
  it('disabled users cannot log in; the last active admin cannot be demoted or disabled', async () => {
    const admin = await bearer('admin@example.com');
    await request(app).patch('/users/new@example.com').set('Authorization', admin).send({ disabled: true }).expect(200);
    await login('new@example.com', 'long enough password').expect(401);
    await request(app).patch('/users/admin@example.com').set('Authorization', admin).send({ role: 'editor' }).expect(409);
    await request(app).patch('/users/admin@example.com').set('Authorization', admin).send({ disabled: true }).expect(409);
    await request(app).patch('/users/admin@example.com').set('Authorization', admin).send({ passwordHash: 'x' }).expect(400);
  });
  it('lets users change their own password with the current one', async () => {
    const ed = await bearer('ed@example.com');
    await request(app).post('/me/password').set('Authorization', ed).send({ current: 'nope nope nope', next: 'a brand new passphrase' }).expect(403);
    await request(app).post('/me/password').set('Authorization', ed).send({ current: PW, next: 'a brand new passphrase' }).expect(204);
    await login('ed@example.com', 'a brand new passphrase').expect(200);
    const me = await request(app).get('/me').set('Authorization', ed).expect(200);
    expect(me.body).toMatchObject({ email: 'ed@example.com', role: 'editor' });
  });
  it('keeps the signing key across restarts', async () => {
    const a = await loadKeys(m), b = await loadKeys(m);
    expect(a.signer.kid).toBe(b.signer.kid);
  });
});
