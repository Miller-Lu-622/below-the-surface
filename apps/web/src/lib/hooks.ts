import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useLang } from '../i18n';
import { markSeen } from './progress';

export const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- server state (TanStack Query) ---------- */
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: api.catalog, staleTime: 60_000 });
export const useTopic = (id: string) => useQuery({ queryKey: ['topic', id], queryFn: () => api.topic(id), staleTime: 60_000 });
export const useThings = () => { const { lang } = useLang(); return useQuery({ queryKey: ['things', lang], queryFn: () => api.things(lang), staleTime: 60_000 }); };
export const useStandards = (q: string) => {
  const { lang } = useLang();
  return useQuery({ queryKey: ['standards', lang, q], queryFn: () => api.standards(lang, q), placeholderData: keepPreviousData, staleTime: 60_000 });
};
export const useSearch = (q: string, enabled: boolean) => {
  const { lang } = useLang();
  return useQuery({ queryKey: ['search', lang, q], queryFn: () => api.search(q, lang), placeholderData: keepPreviousData, enabled, staleTime: 30_000 });
};
export const useInsights = () => { const { lang } = useLang(); return useQuery({ queryKey: ['insights', lang], queryFn: () => api.insights(lang), enabled: api.mode === 'live', retry: false }); };
export const useHealth = (enabled: boolean) => useQuery({ queryKey: ['health'], queryFn: api.health, enabled: enabled && api.mode === 'live', refetchInterval: 5000, retry: false });

export function useDebounced<T>(value: T, ms = 150): T {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}

/**
 * Redacted items uncover themselves when scrolled into view (staggered), on click, or all at once.
 * Returns a ref factory for each item and the set of uncovered keys.
 */
export function useReveal(resetKey: string) {
  const [shown, setShown] = useState<Set<string>>(new Set());
  const io = useRef<IntersectionObserver | null>(null);
  const els = useRef(new Map<Element, string>());

  const reveal = useCallback((key: string) => {
    setShown((s) => (s.has(key) ? s : new Set(s).add(key)));
    markSeen(key);
  }, []);

  useEffect(() => {
    setShown(new Set());
    if (reduced || typeof IntersectionObserver === 'undefined') return;
    io.current = new IntersectionObserver((entries) => {
      let n = 0;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.current!.unobserve(e.target);
        const key = els.current.get(e.target)!;
        setTimeout(() => reveal(key), 350 + n++ * 260);
      }
    }, { threshold: 0.6 });
    els.current.forEach((_k, el) => io.current!.observe(el));
    return () => io.current?.disconnect();
  }, [resetKey, reveal]);

  const track = useCallback((key: string) => (el: Element | null) => {
    if (!el) return;
    els.current.set(el, key);
    io.current?.observe(el);
    return () => { els.current.delete(el); io.current?.unobserve(el); };
  }, []);

  const isShown = (key: string) => reduced || shown.has(key);
  const revealAll = (keys: string[]) => keys.forEach(reveal);
  return { track, isShown, reveal, revealAll };
}
