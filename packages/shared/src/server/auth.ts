import type { RequestHandler } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { HttpError } from './service';

const ISSUER = 'below-the-surface';
const AUDIENCE = 'bts-api';
const key = (secret: string) => {
  if (secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return new TextEncoder().encode(secret);
};

export type Role = 'admin' | 'editor';

/** Mint a short-lived token, e.g. for `npm run token -w services/content` or tests. */
export async function mintToken(secret: string, sub: string, role: Role, ttl = '1h'): Promise<string> {
  return new SignJWT({ role }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime(ttl).sign(key(secret));
}

/** Bearer-token guard for write routes. */
export function requireRole(secret: string | undefined, ...roles: Role[]): RequestHandler {
  return async (req, res, next) => {
    if (!secret) return next(new HttpError(503, 'Writes are disabled: JWT_SECRET is not configured'));
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return next(new HttpError(401, 'Missing bearer token'));
    try {
      const { payload } = await jwtVerify(token, key(secret), { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] });
      if (!roles.includes(payload.role as Role)) return next(new HttpError(403, 'Insufficient role'));
      res.locals.user = { sub: payload.sub, role: payload.role };
      next();
    } catch {
      next(new HttpError(401, 'Invalid or expired token'));
    }
  };
}
