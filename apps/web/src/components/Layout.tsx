import { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, Outlet, ScrollRestoration, useMatch } from 'react-router';
import { api } from '../api';
import { LangProvider, useLang, useLangPath, useT } from '../i18n';
import { boot } from '../lib/hooks';
import { hydrate } from '../lib/progress';
import { Discover } from './Discover';
import { SearchPalette } from './SearchPalette';
import { L } from './ui';

const UI = createContext({ openSearch: () => {}, openDiscover: () => {} });
export const useUI = () => useContext(UI);

const EYE = <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
export const SEARCH = <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>;

function Header() {
  const t = useT();
  const { lang, setLang } = useLang();
  const { openSearch, openDiscover } = useUI();
  const lp = useLangPath();
  const nav = (to: string, label: string, end = false) => <NavLink to={lp(to)} end={end} viewTransition>{label}</NavLink>;
  return (
    <header className="top">
      <div className="wrap">
        <L className="brand" to="/">
          <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="9" fill="#0b1a26" /><path d="M9 13l4-5 3 3 2-2 3 4z" fill="#fff" /><path d="M5 14.5h20" stroke="#9fcfdf" strokeWidth="1.4" /><path d="M8.5 15.5l3.5 8 6 1.5 4-6.5-1-3z" fill="#4f8fab" /></svg>
          <span>{t.brand}</span>
        </L>
        <nav className="navl" aria-label="Site">
          {nav('/', t.navA, true)}{nav('/situations', t.navS)}{nav('/things', t.navT)}{nav('/standards', t.navB)}{nav('/scan', t.navScan)}
        </nav>
        <button type="button" className="sbtn dbtn" onClick={openDiscover} aria-label={t.discover}><span className="ic">{EYE}</span><span>{t.discover}</span></button>
        <button type="button" className="sbtn" onClick={openSearch} aria-keyshortcuts="Meta+K Control+K"><span className="ic">{SEARCH}</span><span>{t.sTxt}</span><kbd aria-hidden="true">⌘K</kbd></button>
        <div className="lang" role="group" aria-label="Language">
          {(['en', 'zh'] as const).map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => lang !== l && setLang(l)}>{l === 'en' ? 'EN' : '中'}</button>
          ))}
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const t = useT();
  const { lang } = useLang();
  const base = import.meta.env.BASE_URL;
  return (
    <footer>
      <div className="wrap">
        <span>{t.disc}</span>
        <span>
          {t.foot} · <a href="https://github.com/Miller-Lu-622/below-the-surface">GitHub</a> · <L to="/architecture">{t.archLink}</L> · <L to="/admin">{lang === 'zh' ? '内容管理' : 'Admin'}</L> · {api.mode === 'live' && <><a href={`${import.meta.env.VITE_API_URL}/docs/`}>API docs</a> · </>}
          <a href={`${base}v6/`}>{t.v6Link}</a> · <a href={`${base}ocean/`}>{t.oceanLink}</a> · <a href={`${base}classic/`}>{t.classic}</a>
        </span>
      </div>
    </footer>
  );
}

/** Root route: the language comes from the URL, so the provider sits inside the router. */
export function Layout() {
  return <LangProvider><Shell /></LangProvider>;
}

function Shell() {
  const [search, setSearch] = useState(false);
  const [discover, setDiscover] = useState(false);
  const onTopicEn = useMatch('/topics/:id');
  const onTopicZh = useMatch('/zh/topics/:id');
  const onTopic = onTopicEn ?? onTopicZh;

  useEffect(() => { boot.hydrating = false; void hydrate(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && tag !== 'input' && tag !== 'textarea')) {
        e.preventDefault();
        setSearch(true);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <UI.Provider value={{ openSearch: () => setSearch(true), openDiscover: () => setDiscover(true) }}>
      <Header />
      <div className={`prog${onTopic ? ' on' : ''}`} />
      <main id="view"><Outlet /></main>
      <Footer />
      {search && <SearchPalette onClose={() => setSearch(false)} />}
      {discover && <Discover onClose={() => setDiscover(false)} />}
      <ScrollRestoration getKey={(loc) => loc.pathname} />
    </UI.Provider>
  );
}
