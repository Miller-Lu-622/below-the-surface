import type { RequestHandler } from 'express';
import { createLocalJWKSet, createRemoteJWKSet, exportJWK, generateKeyPair, importJWK, jwtVerify, SignJWT, type JWK, type JWTVerifyGetKey } from 'jose';
import { HttpError } from './service';

const ISSUER = 'below-the-surface';
const AUDIENCE = 'bts-api';
const ALG = 'ES256';

export type Role = 'admin' | 'editor';
export const ROLES: readonly Role[] = ['admin', 'editor'];
/** Who made a request, from a verified token. Stored on every content revision. */
export interface Actor { sub: string; role: Role; name: string }

/**
 * Tokens are signed by the identity service with a private ES256 key and verified everywhere else
 * with its public key (JWKS). A compromised content service can check tokens but never mint them,
 * and keys can rotate: the JWKS lists every key still in use, selected by `kid`.
 */
export interface Signer { kid: string; publicJwk: JWK; sign(actor: Actor, ttl?: string): Promise<string> }
export interface KeyPair { kid: string; privateJwk: JWK; publicJwk: JWK }

export async function newKeyPair(): Promise<KeyPair> {
  const { privateKey, publicKey } = await generateKeyPair(ALG, { extractable: true });
  const kid = crypto.randomUUID();
  return {
    kid,
    privateJwk: { ...(await exportJWK(privateKey)), kid, alg: ALG },
    publicJwk: { ...(await exportJWK(publicKey)), kid, alg: ALG, use: 'sig' },
  };
}

export async function signerFrom(pair: KeyPair): Promise<Signer> {
  const key = await importJWK(pair.privateJwk, ALG);
  return {
    kid: pair.kid,
    publicJwk: pair.publicJwk,
    sign: (a, ttl = '2h') =>
      new SignJWT({ role: a.role, name: a.name })
        .setProtectedHeader({ alg: ALG, kid: pair.kid })
        .setSubject(a.sub).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime(ttl)
        .sign(key),
  };
}

export type Verifier = JWTVerifyGetKey;
/** Fetches and caches the identity service's JWKS; refetches on an unknown `kid` (key rotation). */
export const remoteVerifier = (url: string): Verifier => createRemoteJWKSet(new URL(url), { cacheMaxAge: 10 * 60_000, cooldownDuration: 30_000 });
export const localVerifier = (keys: JWK[]): Verifier => createLocalJWKSet({ keys });

export async function verifyToken(verifier: Verifier, token: string): Promise<Actor> {
  const { payload } = await jwtVerify(token, verifier, { issuer: ISSUER, audience: AUDIENCE, algorithms: [ALG] });
  if (!ROLES.includes(payload.role as Role) || !payload.sub) throw new Error('bad claims');
  return { sub: payload.sub, role: payload.role as Role, name: String(payload.name ?? payload.sub) };
}

/** Bearer-token guard. Puts the caller on res.locals.user (an Actor). */
export function requireRole(verifier: Verifier | undefined, ...roles: Role[]): RequestHandler {
  return async (req, res, next) => {
    if (!verifier) return next(new HttpError(503, 'Writes are disabled: no token verifier (JWKS_URL) is configured'));
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return next(new HttpError(401, 'Missing bearer token'));
    let actor: Actor;
    try {
      actor = await verifyToken(verifier, token);
    } catch {
      return next(new HttpError(401, 'Invalid or expired token'));
    }
    if (!roles.includes(actor.role)) return next(new HttpError(403, 'Insufficient role'));
    res.locals.user = actor;
    next();
  };
}

/** Test helper: a key pair, its signer and a verifier that trusts it. */
export async function testKeys() {
  const pair = await newKeyPair();
  const signer = await signerFrom(pair);
  return { signer, verifier: localVerifier([pair.publicJwk]), token: (role: Role, sub = `${role}@example.com`) => signer.sign({ sub, role, name: sub }) };
}
