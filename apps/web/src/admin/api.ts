import { diff, summarize, Topic, touched, type Change, type Revision, type RevisionMeta, type TopicSummary } from '@bts/shared';
import { api as site } from '../api';
import { getSession, setSession, type AdminRole, type AdminUser, type Session } from './session';

export class AdminError extends Error {
  constructor(public status: number, message: string, public details?: any) { super(message); }
}
export interface SaveOut { rev: number; unchanged: boolean; changed: string[] }
export interface Opts { rev?: number; note: string }

/** Everything the admin needs. Live: the gateway. Sandbox: the same rules, in this browser only. */
export interface AdminApi {
  mode: 'live' | 'sandbox';
  login(email: string, password: string): Promise<Session>;
  list(): Promise<TopicSummary[]>;
  topic(id: string): Promise<{ topic: Topic; rev: number } | null>;
  save(id: string, topic: Topic, o: Opts): Promise<SaveOut>;
  remove(id: string, o: Opts): Promise<void>;
  revisions(id: string): Promise<RevisionMeta[]>;
  revision(id: string, rev: number): Promise<{ revision: Revision; changes: Change[] }>;
  restore(id: string, rev: number, o: Opts): Promise<SaveOut>;
  log(limit?: number): Promise<RevisionMeta[]>;
  users(): Promise<AdminUser[]>;
  createUser(u: { email: string; name: string; role: AdminRole; password: string }): Promise<AdminUser>;
  updateUser(email: string, patch: { name?: string; role?: AdminRole; disabled?: boolean; password?: string }): Promise<AdminUser>;
  changePassword(current: string, next: string): Promise<void>;
  reset(): void;
}

/* ---------- live ---------- */
function liveAdmin(base: string): AdminApi {
  const u = (p: string) => `${base.replace(/\/$/, '')}${p}`;
  async function call<T>(path: string, init: RequestInit & { rev?: number } = {}): Promise<T> {
    const s = getSession();
    const headers: Record<string, string> = { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}) };
    if (s?.token) headers.authorization = `Bearer ${s.token}`;
    if (init.rev !== undefined) headers['if-match'] = `"${init.rev}"`;
    const res = await fetch(u(path), { ...init, headers, cache: 'no-store' });
    if (res.status === 204) return undefined as T;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && s && !path.startsWith('/identity/login')) setSession(null, 'expired');
      throw new AdminError(res.status, body.error ?? res.statusText, body.details ?? body.issues);
    }
    return body as T;
  }
  const q = (note: string) => (note ? `?note=${encodeURIComponent(note)}` : '');
  return {
    mode: 'live',
    async login(email, password) {
      const r = await call<{ token: string; expiresIn: number; user: AdminUser }>('/identity/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      return { token: r.token, user: r.user, expiresAt: Date.now() + r.expiresIn * 1000 - 60_000, sandbox: false };
    },
    list: () => call('/content/topics'),
    topic: async (id) => {
      try { const r = await call<{ topic: Topic; rev: number }>(`/content/topics/${id}`); return { topic: r.topic, rev: r.rev }; }
      catch (e) { if (e instanceof AdminError && e.status === 404) return null; throw e; }
    },
    save: (id, topic, o) => { const { _id, ...body } = topic; return call(`/content/topics/${id}${q(o.note)}`, { method: 'PUT', body: JSON.stringify(body), rev: o.rev }); },
    remove: (id, o) => call(`/content/topics/${id}${q(o.note)}`, { method: 'DELETE', rev: o.rev }),
    revisions: (id) => call(`/content/topics/${id}/revisions`),
    revision: (id, rev) => call(`/content/topics/${id}/revisions/${rev}`),
    restore: (id, rev, o) => call(`/content/topics/${id}/revisions/${rev}/restore${q(o.note)}`, { method: 'POST', rev: o.rev }),
    log: (limit = 50) => call(`/content/revisions?limit=${limit}`),
    users: () => call('/identity/users'),
    createUser: (x) => call('/identity/users', { method: 'POST', body: JSON.stringify(x) }),
    updateUser: (email, patch) => call(`/identity/users/${encodeURIComponent(email)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    changePassword: (current, next) => call('/identity/me/password', { method: 'POST', body: JSON.stringify({ current, next }) }),
    reset: () => {},
  };
}

/* ---------- sandbox: GitHub Pages has no backend ---------- */
const STORE = 'bts.sandbox.v1';
interface Store { topics: Record<string, Topic | null>; revs: Record<string, Revision[]> }
const SYSTEM = { sub: 'system', name: 'Seed', role: 'system' };
const ME: AdminUser = { email: 'you@sandbox', name: 'You', role: 'admin', disabled: false, lastLoginAt: null, createdAt: null };

function sandboxAdmin(): AdminApi {
  const load = (): Store => { try { return JSON.parse(localStorage.getItem(STORE) ?? '') as Store; } catch { return { topics: {}, revs: {} }; } };
  const keep = (s: Store) => {
    try { localStorage.setItem(STORE, JSON.stringify(s)); }
    catch { throw new AdminError(507, 'This browser’s storage is full. Reset the sandbox to continue.'); }
  };
  const published = async (id: string) => { try { return (await site.topic(id)).topic; } catch { return null; } };
  const current = async (s: Store, id: string) => (id in s.topics ? s.topics[id] : published(id));
  const meta = ({ doc: _doc, ...m }: Revision): RevisionMeta => m;
  const me = () => { const u = getSession()?.user ?? ME; return { sub: u.email, name: u.name, role: u.role }; };

  async function commit(id: string, next: Topic | null, action: 'update' | 'restore' | 'delete', o: Opts): Promise<SaveOut> {
    const s = load();
    const hist = s.revs[id] ?? [];
    const cur = await current(s, id);
    const rev = hist.at(-1)?.rev ?? 0;
    if (o.rev !== undefined && o.rev !== rev) throw new AdminError(412, 'Someone saved this topic after you opened it', { latest: hist.at(-1) && meta(hist.at(-1)!) });
    if (!next && !cur) throw new AdminError(404, 'No such topic');
    if (next) {
      const ok = Topic.safeParse(next);
      if (!ok.success) throw new AdminError(400, 'Invalid request', ok.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
      next = ok.data;
    }
    const changes = next ? diff(cur ?? {}, next) : [];
    if (next && cur && !changes.length) return { rev, unchanged: true, changed: [] };
    if (!hist.length && cur) hist.push({ topicId: id, rev: 0, at: new Date(0).toISOString(), by: SYSTEM, action: 'seed', note: '', changed: [], doc: cur });
    const changed = next ? touched(changes).filter((p) => p !== '_id') : ['deleted'];
    hist.push({ topicId: id, rev: rev + 1, at: new Date().toISOString(), by: me(), action: cur ? action : 'create', note: o.note, changed, doc: next });
    s.revs[id] = hist;
    s.topics[id] = next;
    keep(s);
    return { rev: rev + 1, unchanged: false, changed };
  }

  const nope = async (): Promise<never> => { throw new AdminError(501, 'Not available in the sandbox: accounts live in the identity service.'); };
  return {
    mode: 'sandbox',
    async login() { return { token: null, user: ME, expiresAt: Date.now() + 12 * 3600_000, sandbox: true }; },
    async list() {
      const s = load();
      const cat = await site.catalog();
      const out = cat.topics.filter((t) => s.topics[t._id] !== null).map((t) => (s.topics[t._id] ? summarize(s.topics[t._id]!) : t));
      for (const [id, t] of Object.entries(s.topics)) if (t && !cat.topics.some((x) => x._id === id)) out.push(summarize(t));
      return out;
    },
    async topic(id) {
      const s = load();
      const t = await current(s, id);
      return t ? { topic: t, rev: s.revs[id]?.at(-1)?.rev ?? 0 } : null;
    },
    save: (id, topic, o) => commit(id, { ...topic, _id: id }, 'update', o),
    remove: async (id, o) => { await commit(id, null, 'delete', o); },
    async revisions(id) {
      const s = load();
      if (s.revs[id]) return [...s.revs[id]].reverse().map(meta);
      const t = await published(id);
      return t ? [{ topicId: id, rev: 0, at: new Date(0).toISOString(), by: SYSTEM, action: 'seed', note: '', changed: [] }] : [];
    },
    async revision(id, rev) {
      const s = load();
      const hist = s.revs[id] ?? [];
      const cur = hist.find((r) => r.rev === rev) ?? (rev === 0 ? { topicId: id, rev: 0, at: new Date(0).toISOString(), by: SYSTEM, action: 'seed' as const, note: '', changed: [], doc: await published(id) } : null);
      if (!cur) throw new AdminError(404, 'No such revision');
      const prev = hist.find((r) => r.rev === rev - 1);
      return { revision: cur, changes: diff(prev?.doc ?? null, cur.doc) };
    },
    async restore(id, rev, o) {
      const { revision } = await this.revision(id, rev);
      if (!revision.doc) throw new AdminError(404, 'Nothing to restore at that revision');
      return commit(id, revision.doc, 'restore', { ...o, note: o.note || `Restored r${rev}` });
    },
    async log(limit = 50) {
      return Object.values(load().revs).flat().filter((r) => r.action !== 'seed').sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map(meta);
    },
    users: async () => [getSession()?.user ?? ME],
    createUser: nope,
    updateUser: nope,
    changePassword: nope,
    reset: () => { try { localStorage.removeItem(STORE); } catch { /* ignore */ } },
  };
}

const API_URL = import.meta.env.VITE_API_URL as string | undefined;
export const admin: AdminApi = API_URL ? liveAdmin(API_URL) : sandboxAdmin();
