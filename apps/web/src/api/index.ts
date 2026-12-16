import {
  catalog, hiddenPool, neighbours, pickDiscover, SearchEngine, searchDocs, standardsOf, thingsOf,
  type Catalog, type HiddenRow, type Lang, type Neighbours, type SearchGroup, type Snapshot, type StandardRow, type ThingRow, type Topic,
} from '@bts/shared';

export interface Health {
  status: 'ok' | 'degraded';
  services: Record<string, { status: 'up' | 'down'; ms: number }>;
  bus: string;
  breakers: Record<string, string>;
}
export interface DiscoverResult { point: HiddenRow | null; total: number; degraded?: string[] }
export type InsightRow = HiddenRow & { count: number };

/** Everything the UI needs, behind one interface with two implementations. */
export interface Api {
  mode: 'live' | 'static';
  catalog(): Promise<Catalog>;
  topic(id: string): Promise<{ topic: Topic } & Neighbours>;
  things(lang: Lang): Promise<ThingRow[]>;
  standards(lang: Lang, q: string): Promise<StandardRow[]>;
  search(q: string, lang: Lang): Promise<{ groups: SearchGroup[]; tookMs?: number }>;
  discover(lang: Lang, visitor: string, seen: ReadonlySet<string>, avoid?: string): Promise<DiscoverResult>;
  insights(lang: Lang): Promise<InsightRow[] | null>;
  health(): Promise<Health | null>;
  loadSeen(visitor: string): Promise<string[]>;
  saveSeen(visitor: string, keys: string[]): Promise<void>;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { accept: 'application/json', ...init?.headers } });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${url}`);
  return res.json() as Promise<T>;
}

/* ---------- live: the gateway in front of the microservices ---------- */
function liveApi(base: string): Api {
  const u = (p: string) => `${base.replace(/\/$/, '')}${p}`;
  return {
    mode: 'live',
    catalog: () => get(u('/content/catalog')),
    topic: (id) => get(u(`/content/topics/${encodeURIComponent(id)}`)),
    things: (lang) => get(u(`/content/things?lang=${lang}`)),
    standards: (lang, q) => get(u(`/content/standards?lang=${lang}&q=${encodeURIComponent(q)}`)),
    search: (q, lang) => get(u(`/search?lang=${lang}&q=${encodeURIComponent(q)}`)),
    discover: (lang, visitor, _seen, avoid) => get(u(`/discover?lang=${lang}&visitor=${visitor}${avoid ? `&avoid=${avoid}` : ''}`)),
    insights: async (lang) => (await get<{ items: InsightRow[] }>(u(`/insights/top?lang=${lang}`))).items,
    health: async () => {
      const res = await fetch(u('/health'));
      return res.status === 200 || res.status === 503 ? res.json() : null;
    },
    loadSeen: async (visitor) => (await get<{ seen: string[] }>(u(`/progress/visitors/${visitor}`))).seen,
    saveSeen: async (visitor, keys) => {
      await get(u(`/progress/visitors/${visitor}/seen`), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys }) });
    },
  };
}

/* ---------- static: GitHub Pages, no backend ---------- */
let snap: Promise<Snapshot> | null = null;
/** Prerendering hands the snapshot over directly instead of fetching it. */
export const primeSnapshot = (s: Snapshot) => { snap = Promise.resolve(s); };

function staticApi(snapshotUrl: string): Api {
  const load = () => (snap ??= get<Snapshot>(snapshotUrl));
  const engines = new Map<Lang, SearchEngine>();
  const engine = async (lang: Lang) => {
    if (!engines.has(lang)) engines.set(lang, new SearchEngine(searchDocs(await load(), lang)));
    return engines.get(lang)!;
  };
  return {
    mode: 'static',
    catalog: async () => catalog(await load()),
    topic: async (id) => {
      const s = await load();
      const topic = s.topics.find((t) => t._id === id);
      if (!topic) throw new ApiError(404, 'No such topic');
      return { topic, ...neighbours(s.topics, topic) };
    },
    things: async (lang) => thingsOf((await load()).topics, lang),
    standards: async (lang, q) => standardsOf((await load()).topics, lang, q),
    search: async (q, lang) => {
      const t0 = performance.now();
      const groups = (await engine(lang)).search(q);
      return { groups, tookMs: +(performance.now() - t0).toFixed(2) };
    },
    discover: async (lang, _visitor, seen, avoid) => {
      const pool = hiddenPool((await load()).topics, lang);
      return { point: pickDiscover(pool, seen, avoid), total: pool.length };
    },
    insights: async () => null,
    health: async () => null,
    loadSeen: async () => [],
    saveSeen: async () => {},
  };
}

const API_URL = import.meta.env.VITE_API_URL as string | undefined;
export const api: Api = API_URL ? liveApi(API_URL) : staticApi(`${import.meta.env.BASE_URL}data/snapshot.json`);
