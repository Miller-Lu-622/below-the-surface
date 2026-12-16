import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Lang } from '@bts/shared';
import strings from './i18n/strings.json';

export type Strings = (typeof strings)['en'];
const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });

/**
 * The language lives in the URL: English at /topics/x, Chinese at /zh/topics/x. Each page has one
 * address per language, so both can be prerendered, indexed and shared.
 */
export const langOf = (pathname: string): Lang => (/^\/zh(\/|$)/.test(pathname) ? 'zh' : 'en');

/** The same page in another language. */
export function withLang(lang: Lang, path: string): string {
  const rest = path.replace(/^\/zh(?=\/|$)/, '') || '/';
  if (lang === 'en') return rest;
  return rest === '/' ? '/zh' : `/zh${rest}`;
}

export const LANG_KEY = 'bts-lang';

export function LangProvider({ children }: { children: ReactNode }) {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const lang = langOf(pathname);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  }, [lang]);
  // view transition cross-fades the page; preventScrollReset keeps the reader where they were
  const setLang = (l: Lang) => { if (l !== lang) navigate(withLang(l, pathname) + search + hash, { viewTransition: true, preventScrollReset: true }); };
  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);
export const useT = (): Strings => strings[useContext(Ctx).lang] as Strings;
/** Prefix an app path with the current language. */
export const useLangPath = () => { const { lang } = useLang(); return (p: string) => withLang(lang, p); };
export const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
