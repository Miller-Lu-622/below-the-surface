import { newKeyPair, signerFrom, type Role, type Signer } from '@bts/shared/server';
import { dummyHash, hashPassword, verifyPassword } from './passwords';
import type { Models, User } from './models';

export const MAX_FAILED = 5;
export const LOCK_MS = 15 * 60_000;

/** What leaves the service: never the hash or the lockout counters. */
export const publicUser = (u: User) => ({
  email: u._id, name: u.name, role: u.role, disabled: u.disabled,
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null, createdAt: u.createdAt?.toISOString() ?? null,
});
export type PublicUser = ReturnType<typeof publicUser>;

export const normEmail = (e: string) => e.trim().toLowerCase();

export function userStore(m: Models) {
  return {
    count: () => m.User.estimatedDocumentCount(),
    get: (email: string) => m.User.findById(normEmail(email)).lean<User>(),
    list: () => m.User.find().sort({ role: 1, _id: 1 }).lean<User[]>(),
    activeAdmins: () => m.User.countDocuments({ role: 'admin', disabled: false }),

    async create(u: { email: string; name: string; role: Role; password: string }) {
      const doc = await m.User.create({ _id: normEmail(u.email), name: u.name, role: u.role, passwordHash: await hashPassword(u.password) });
      return doc.toObject() as User;
    },

    async update(email: string, patch: { name?: string; role?: Role; disabled?: boolean; password?: string }) {
      const set: Partial<User> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.role !== undefined) set.role = patch.role;
      if (patch.disabled !== undefined) set.disabled = patch.disabled;
      if (patch.password !== undefined) Object.assign(set, { passwordHash: await hashPassword(patch.password), failed: 0, lockedUntil: null });
      return m.User.findByIdAndUpdate(normEmail(email), { $set: set }, { new: true }).lean<User>();
    },

    /**
     * Password check with lockout: 5 failures in a row lock the account for 15 minutes.
     * Unknown emails still pay for one scrypt, so response time doesn't reveal which emails exist.
     */
    async authenticate(email: string, password: string): Promise<{ ok: true; user: User } | { ok: false; reason: 'invalid' | 'locked'; retryAfter?: number }> {
      const u = await m.User.findById(normEmail(email)).lean<User>();
      if (!u) { await verifyPassword(password, await dummyHash()); return { ok: false, reason: 'invalid' }; }
      if (u.lockedUntil && u.lockedUntil.getTime() > Date.now()) return { ok: false, reason: 'locked', retryAfter: Math.ceil((u.lockedUntil.getTime() - Date.now()) / 1000) };
      const good = await verifyPassword(password, u.passwordHash);
      if (!good || u.disabled) {
        if (!good) {
          const failed = u.failed + 1;
          await m.User.updateOne({ _id: u._id }, failed >= MAX_FAILED ? { $set: { failed: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } } : { $set: { failed } });
        }
        return { ok: false, reason: 'invalid' };
      }
      await m.User.updateOne({ _id: u._id }, { $set: { failed: 0, lockedUntil: null, lastLoginAt: new Date() } });
      return { ok: true, user: u };
    },
  };
}
export type UserStore = ReturnType<typeof userStore>;

/** The newest stored key signs; on first start one is generated and stored. */
export async function loadKeys(m: Models): Promise<{ signer: Signer; publicKeys: object[] }> {
  let keys = await m.Key.find().sort({ createdAt: -1 }).lean();
  if (!keys.length) {
    const pair = await newKeyPair();
    await m.Key.create({ _id: pair.kid, ...pair });
    keys = await m.Key.find().sort({ createdAt: -1 }).lean();
  }
  const [newest] = keys as any[];
  return { signer: await signerFrom(newest), publicKeys: keys.map((k: any) => k.publicJwk) };
}
