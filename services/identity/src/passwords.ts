import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { z } from 'zod';

/** At least 12 characters; length beats composition rules (NIST SP 800-63B). */
export const Password = z.string().min(12, 'at least 12 characters').max(200);

const N = 2 ** 15, r = 8, p = 1, LEN = 32;
const derive = (pw: string, salt: Buffer, o: ScryptOptions, len: number) =>
  new Promise<Buffer>((ok, fail) => scrypt(pw.normalize('NFKC'), salt, len, { ...o, maxmem: 128 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));

/** scrypt with a random 16-byte salt, stored as scrypt$N$r$p$salt$hash so parameters can be raised later. */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(pw, salt, { N, r, p }, LEN);
  return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, rr, pp, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hash, 'base64');
  const got = await derive(pw, Buffer.from(salt, 'base64'), { N: +n, r: +rr, p: +pp }, want.length);
  return timingSafeEqual(got, want);
}

/** Checked against when the email is unknown, so a miss takes as long as a wrong password. */
let dummy: Promise<string> | null = null;
export const dummyHash = () => (dummy ??= hashPassword(randomBytes(18).toString('base64')));
