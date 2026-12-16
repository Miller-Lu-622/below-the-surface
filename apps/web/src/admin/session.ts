import { useSyncExternalStore } from 'react';

export type AdminRole = 'admin' | 'editor';
export interface AdminUser { email: string; name: string; role: AdminRole; disabled: boolean; lastLoginAt: string | null; createdAt: string | null }
export interface Session { token: string | null; user: AdminUser; expiresAt: number; sandbox: boolean }

/**
 * The signed-in session lives in memory and sessionStorage (per tab, gone when the tab closes),
 * not localStorage: a 2-hour editing token shouldn't outlive the window it was typed into.
 */
const KEY = 'bts.admin.session';
const subs = new Set<() => void>();
let current: Session | null = null;
let notice: string | null = null;
try {
  const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(KEY) : null;
  const s = raw ? (JSON.parse(raw) as Session) : null;
  current = s && s.expiresAt > Date.now() ? s : null;
} catch { /* private mode */ }

const emit = () => subs.forEach((f) => f());
export function setSession(s: Session | null, why?: string) {
  current = s;
  notice = why ?? null;
  try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  emit();
}
export const getSession = () => (current && current.expiresAt > Date.now() ? current : null);
export const takeNotice = () => notice;

export function useSession(): Session | null {
  return useSyncExternalStore(
    (cb) => { subs.add(cb); return () => subs.delete(cb); },
    () => current,
    () => null, // prerendered: signed out
  );
}
