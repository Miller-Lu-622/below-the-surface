import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { LANG_KEY, withLang } from './i18n';
import { boot } from './lib/hooks';
import { BASENAME, routes } from './routes';
import './styles.css';
import './extra.css';

const base = BASENAME === '/' ? '' : BASENAME;

/** Links from the hash-routed versions (#/topics/x, #nasal-rinse) move to real paths. */
function upgradeLegacyLinks() {
  const { pathname, hash } = location;
  if (hash.startsWith('#/')) history.replaceState(null, '', base + hash.slice(1));
  else if (/^#[a-z0-9-]+$/.test(hash) && (pathname === `${base}/` || pathname === base)) history.replaceState(null, '', `${base}/${hash.slice(1)}`);
}

/** A returning reader who chose Chinese lands on the Chinese home page. Deep links keep their language. */
function preferLanguage() {
  try {
    if (localStorage.getItem(LANG_KEY) === 'zh' && (location.pathname === `${base}/` || location.pathname === base)) history.replaceState(null, '', base + withLang('zh', '/'));
  } catch { /* private mode */ }
}

/** The Pages build works offline and installs as an app (see sw.js, written by scripts/prerender.ts). */
function registerServiceWorker() {
  if (import.meta.env.MODE !== 'pages' || !('serviceWorker' in navigator)) return;
  const go = () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch((e) => console.warn('service worker', e));
  if (document.readyState === 'complete') void go(); else addEventListener('load', () => void go(), { once: true });
}

async function main() {
  const before = location.pathname;
  upgradeLegacyLinks();
  preferLanguage();
  const moved = location.pathname !== before; // the prerendered HTML belongs to another page now
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
  const router = createBrowserRouter(routes(queryClient), { basename: BASENAME });
  // wait for the first route's loaders so the first render already has its data
  if (!router.state.initialized) await new Promise<void>((done) => { const off = router.subscribe((s) => { if (s.initialized) { off(); done(); } }); });

  const root = document.getElementById('root')!;
  const app = (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>
  );
  // prerendered page (GitHub Pages build): attach to the existing HTML; otherwise render from scratch
  if (moved) root.replaceChildren();
  boot.hydrating = root.hasChildNodes();
  if (boot.hydrating) hydrateRoot(root, app);
  else createRoot(root).render(app);
}

registerServiceWorker();
void main();
