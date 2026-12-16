import { Router, type Express } from 'express';
import { z } from 'zod';
import { counter, createApp, finalize, HttpError, localVerifier, notFound, requireRole, type Actor, type Signer } from '@bts/shared/server';
import { Password } from './passwords';
import { normEmail, publicUser, type UserStore } from './users';

const Email = z.string().trim().toLowerCase().email().max(120);
const Name = z.string().trim().min(1).max(80);
const Role = z.enum(['admin', 'editor']);
const TTL = '2h';

/**
 * Identity: users, password login and the signing key. Other services never see a password or
 * the private key; they verify tokens against /.well-known/jwks.json.
 */
export function buildApp({ users, signer, publicKeys, ready = () => true }: { users: UserStore; signer: Signer; publicKeys: object[]; ready?: () => boolean }): Express {
  const app = createApp({ name: 'identity' });
  const logins = counter('bts_identity_logins_total', 'Login attempts by outcome', ['outcome']);
  const verifier = localVerifier(publicKeys as any);
  const anyone = requireRole(verifier, 'admin', 'editor');
  const admin = requireRole(verifier, 'admin');
  const r = Router();

  r.get('/.well-known/jwks.json', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ keys: publicKeys });
  });

  r.post('/login', async (req, res) => {
    const { email, password } = z.object({ email: Email, password: z.string().min(1).max(200) }).parse(req.body);
    const out = await users.authenticate(email, password);
    if (!out.ok) {
      logins.inc({ outcome: out.reason });
      if (out.reason === 'locked') {
        res.setHeader('Retry-After', String(out.retryAfter));
        throw new HttpError(429, 'Too many failed attempts. Try again later.');
      }
      throw new HttpError(401, 'Wrong email or password');
    }
    logins.inc({ outcome: 'ok' });
    const u = out.user;
    const token = await signer.sign({ sub: u._id, role: u.role, name: u.name }, TTL);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ token, expiresIn: 2 * 3600, user: publicUser(u) });
  });

  r.get('/me', anyone, async (_req, res) => {
    const u = await users.get((res.locals.user as Actor).sub);
    if (!u || u.disabled) throw new HttpError(401, 'Account no longer active');
    res.json(publicUser(u));
  });

  r.post('/me/password', anyone, async (req, res) => {
    const { current, next } = z.object({ current: z.string().min(1).max(200), next: Password }).parse(req.body);
    const me = res.locals.user as Actor;
    const out = await users.authenticate(me.sub, current);
    if (!out.ok) throw new HttpError(out.reason === 'locked' ? 429 : 403, 'Current password is wrong');
    await users.update(me.sub, { password: next });
    res.status(204).end();
  });

  /* ---------- user management (admin) ---------- */
  r.get('/users', admin, async (_req, res) => {
    res.json((await users.list()).map(publicUser));
  });

  r.post('/users', admin, async (req, res) => {
    const body = z.object({ email: Email, name: Name, role: Role, password: Password }).parse(req.body);
    if (await users.get(body.email)) throw new HttpError(409, 'A user with that email already exists');
    res.status(201).json(publicUser(await users.create(body)));
  });

  r.patch('/users/:email', admin, async (req, res) => {
    const email = normEmail(Email.parse(req.params.email));
    const patch = z.object({ name: Name.optional(), role: Role.optional(), disabled: z.boolean().optional(), password: Password.optional() }).strict().parse(req.body);
    const target = await users.get(email);
    if (!target) throw notFound('No such user');
    // never leave the system without an active admin
    const losesAdmin = target.role === 'admin' && !target.disabled && ((patch.role && patch.role !== 'admin') || patch.disabled === true);
    if (losesAdmin && (await users.activeAdmins()) <= 1) throw new HttpError(409, 'This is the last active admin');
    res.json(publicUser((await users.update(email, patch))!));
  });

  app.use(r);
  return finalize(app, ready);
}
