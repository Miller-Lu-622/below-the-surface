import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Lang } from '@bts/shared';
import strings from './i18n/strings.json';

export type Strings = (typeof strings)['en'];
const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });

const initial = (): Lang => {
  try { const v = localStorage.getItem('bts-lang'); if (v === 'en' || v === 'zh') return v; } catch { /* ignore */ }
  return 'en';
};

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'; }, [lang]);
  const setLang = (l: Lang) => {
    try { localStorage.setItem('bts-lang', l); } catch { /* ignore */ }
    const apply = () => setLangState(l);
    // cross-fade the whole page when the language flips
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
    else apply();
  };
  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);
export const useT = (): Strings => strings[useContext(Ctx).lang] as Strings;
export const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
