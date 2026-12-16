import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router';
import type { Snapshot } from '@bts/shared';
import { primeSnapshot } from './api';
import { BASENAME, routes } from './routes';

/**
 * Prerendering entry (static build only). Runs the same routes and loaders as the browser, against
 * the snapshot on disk, and returns the page's HTML for scripts/prerender.ts to write out.
 */
export async function render(path: string, snapshot: Snapshot): Promise<{ html: string; status: number }> {
  primeSnapshot(snapshot);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const { query, dataRoutes } = createStaticHandler(routes(queryClient), { basename: BASENAME });
  const url = new URL((BASENAME === '/' ? '' : BASENAME) + path, 'http://prerender.local');
  const context = await query(new Request(url));
  if (context instanceof Response) throw new Error(`${path} redirected to ${context.headers.get('location')}`);
  const router = createStaticRouter(dataRoutes, context);
  const html = renderToString(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <StaticRouterProvider router={router} context={context} hydrate={false} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return { html, status: context.statusCode };
}
