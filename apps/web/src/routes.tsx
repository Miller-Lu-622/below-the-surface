import type { QueryClient } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router';
import type { Lang } from '@bts/shared';
import { Layout } from './components/Layout';
import { queries } from './lib/hooks';
import { Architecture } from './pages/Architecture';
import { Home } from './pages/Home';
import { FieldPage, Resolve, SituationPage, SituationsPage, StandardsPage, ThingsPage } from './pages/Lists';
import { ScanPage } from './pages/Scan';
import { TopicPage } from './pages/Topic';
import { Loading } from './components/ui';

/** The admin is its own chunk: readers never download the editor. */
const Admin = lazy(() => import('./admin/Admin'));
const AdminPage = () => <Suspense fallback={<Loading />}><Admin /></Suspense>;

/** Router basename: '/below-the-surface' on GitHub Pages, '/' elsewhere. */
export const BASENAME = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

/**
 * One route table for the browser and for prerendering. Loaders fill the TanStack Query cache
 * before a page renders, so the page's own useQuery calls find their data synchronously: no loading
 * flash on navigation, and identical markup on the server and in the browser for hydration.
 * A failed fetch stays in the cache as an error, and the page shows it.
 */
export function routes(qc: QueryClient): RouteObject[] {
  const ensure = (...loads: Promise<unknown>[]) => Promise.all(loads.map((p) => p.catch(() => null))).then(() => null);
  const catalog = () => qc.ensureQueryData(queries.catalog());

  const pages = (lang: Lang): RouteObject[] => [
    { index: true, element: <Home />, loader: () => ensure(catalog()) },
    { path: 'fields/:id', element: <FieldPage />, loader: () => ensure(catalog()) },
    { path: 'topics/:id', element: <TopicPage />, loader: ({ params }) => ensure(catalog(), qc.ensureQueryData(queries.topic(params.id!))) },
    { path: 'situations', element: <SituationsPage />, loader: () => ensure(catalog()) },
    { path: 'situations/:id', element: <SituationPage />, loader: () => ensure(catalog()) },
    { path: 'things', element: <ThingsPage />, loader: () => ensure(qc.ensureQueryData(queries.things(lang))) },
    { path: 'standards', element: <StandardsPage />, loader: () => ensure(catalog(), qc.ensureQueryData(queries.standards(lang, ''))) },
    { path: 'scan', element: <ScanPage />, loader: () => ensure(catalog()) },
    { path: 'admin', element: <AdminPage />, loader: () => ensure(catalog()) },
    { path: 'architecture', element: <Architecture /> },
    { path: '*', element: <Resolve />, loader: () => ensure(catalog()) },
  ];

  return [{ path: '/', element: <Layout />, children: [...pages('en'), { path: 'zh', children: pages('zh') }] }];
}
