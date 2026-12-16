import { useSyncExternalStore } from 'react';
import { api } from '../api';

/**
 * Uncovered hidden points. localStorage is the source of truth in the browser (works offline and
 * in static mode); in live mode new keys are batched to the progress service and merged on load.
 */
const VKEY = 'bts-visitor';
const SKEY = 'bts-seen';

const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export const visitorId: string = (() => {
  let id = read<string | null>(VKEY, null);
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) { id = crypto.randomUUID(); write(VKEY, id); }
  return id;
})();

let seen = new Set<string>(read<string[]>(SKEY, []));
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

let pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

export async function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!pending.size || api.mode !== 'live') { pending.clear(); return; }
  const batch = [...pending];
  pending = new Set();
  try { await api.saveSeen(visitorId, batch); } catch { batch.forEach((k) => pending.add(k)); } // retry with the next batch
}

export function markSeen(key: string) {
  if (seen.has(key)) return;
  seen = new Set(seen).add(key);
  write(SKEY, [...seen]);
  pending.add(key);
  if (!timer) timer = setTimeout(flush, 1200);
  emit();
}

/** Merge server-side progress (another tab, a cleared cache) and push anything only we have. */
export async function hydrate() {
  if (api.mode !== 'live') return;
  try {
    const remote = await api.loadSeen(visitorId);
    const merged = new Set([...seen, ...remote]);
    const localOnly = [...seen].filter((k) => !remote.includes(k));
    if (merged.size !== seen.size) { seen = merged; write(SKEY, [...seen]); emit(); }
    if (localOnly.length) { localOnly.forEach((k) => pending.add(k)); await flush(); }
  } catch { /* progress service down: keep working locally */ }
}

if (typeof addEventListener === 'function') addEventListener('pagehide', () => { void flush(); });

const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const NONE: ReadonlySet<string> = new Set();
/** Prerendered HTML is built with nothing uncovered; the browser's own progress appears right after hydration. */
export function useSeen(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => seen, () => NONE);
}
export const getSeen = () => seen;
