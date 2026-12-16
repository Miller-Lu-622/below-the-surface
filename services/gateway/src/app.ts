import type { ServerResponse } from 'node:http';
import cors from 'cors';
import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createProxyMiddleware } from 'http-proxy-middleware';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { Lang, pickDiscover, SeenKey, VisitorId, type HiddenRow } from '@bts/shared';
import { CircuitBreaker, counter, createApp, fetchJson, finalize, gauge, proxySpan, traceHeaders, type Bus } from '@bts/shared/server';
import { openapi } from './openapi';

export interface Upstreams { content: string; search: string; progress: string; identity?: string }

export function buildApp({ up, bus, corsOrigins = [], rateLimitPerMin = 300 }: { up: Upstreams; bus?: Bus; corsOrigins?: string[]; rateLimitPerMin?: number }) {
  const app = createApp({ name: 'gateway', json: false });
  const breakers = { content: new CircuitBreaker('content'), progress: new CircuitBreaker('progress') };
  const STATE = { closed: 0, 'half-open': 1, open: 2 } as const;
  gauge('bts_circuit_breaker_state', 'Circuit breaker per upstream: 0 closed, 1 half-open, 2 open', ['upstream'], function () {
    for (const [name, b] of Object.entries(breakers)) this.set({ upstream: name }, STATE[b.state]);
  });
  const degradedTotal = counter('bts_gateway_degraded_responses_total', 'Composed responses served without an optional upstream', ['endpoint', 'upstream']);
  const rid = (req: Request) => req.headers['x-request-id'] as string;

  app.use('/api', cors({ origin: corsOrigins.length ? corsOrigins : true, exposedHeaders: ['x-request-id', 'etag'] }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: rateLimitPerMin, standardHeaders: 'draft-7', legacyHeaders: false }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 60, skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS', standardHeaders: 'draft-7', legacyHeaders: false }));
  // password guessing: 10 login attempts per minute per address (the identity service also locks accounts)
  app.use('/api/identity/login', rateLimit({ windowMs: 60_000, limit: 10, skip: (req) => req.method !== 'POST', standardHeaders: 'draft-7', legacyHeaders: false }));

  /* ---------- reverse proxy: one public origin, many services ---------- */
  const proxy = (target: string, name: string) =>
    createProxyMiddleware({
      target,
      changeOrigin: true,
      proxyTimeout: 5000,
      on: {
        // carry the trace into the service behind the proxy
        proxyReq: (proxyReq) => { for (const [k, v] of Object.entries(traceHeaders())) proxyReq.setHeader(k, v); },
        error: (_err, _req, res) => {
          const r = res as ServerResponse;
          if ('writeHead' in r && !r.headersSent) {
            r.writeHead(502, { 'content-type': 'application/json' });
            r.end(JSON.stringify({ error: `${name} service unavailable` }));
          }
        },
      },
    });
  app.use('/api/content', proxySpan('content'), proxy(up.content, 'content'));
  app.use('/api/search', proxySpan('search'), proxy(up.search, 'search'));
  app.use('/api/progress', proxySpan('progress'), proxy(up.progress, 'progress'));
  if (up.identity) app.use('/api/identity', proxySpan('identity'), proxy(up.identity, 'identity'));

  /* ---------- composition (backend-for-frontend) ---------- */
  const pools = new Map<Lang, { rows: HiddenRow[]; at: number }>();
  const POOL_TTL = 60_000;
  bus?.subscribe('content.>', () => pools.clear()); // content changed: drop the cache now, not in a minute

  const hidden = async (lang: Lang, requestId: string) => {
    const hit = pools.get(lang);
    if (hit && Date.now() - hit.at < POOL_TTL) return hit.rows;
    const rows = await fetchJson<HiddenRow[]>(`${up.content}/hidden?lang=${lang}`, { requestId, breaker: breakers.content });
    pools.set(lang, { rows, at: Date.now() });
    return rows;
  };
  /** Progress is optional for these endpoints: if it's down, degrade instead of failing. */
  const seenOf = async (visitor: string | undefined, requestId: string): Promise<{ seen: string[]; degraded: boolean }> => {
    if (!visitor) return { seen: [], degraded: false };
    try {
      const v = await fetchJson<{ seen: string[] }>(`${up.progress}/visitors/${visitor}`, { requestId, breaker: breakers.progress, timeoutMs: 800 });
      return { seen: v.seen, degraded: false };
    } catch {
      return { seen: [], degraded: true };
    }
  };

  const r = Router();
  r.get('/discover', async (req, res) => {
    const q = z.object({ lang: Lang.default('en'), visitor: VisitorId.optional(), avoid: SeenKey.optional() }).parse(req.query);
    const [pool, { seen, degraded }] = await Promise.all([hidden(q.lang, rid(req)), seenOf(q.visitor, rid(req))]);
    const point = pickDiscover(pool, new Set(seen), q.avoid);
    if (degraded) degradedTotal.inc({ endpoint: 'discover', upstream: 'progress' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ point, seen: seen.length, total: pool.length, ...(degraded ? { degraded: ['progress'] } : {}) });
  });

  r.get('/insights/top', async (req, res) => {
    const { lang } = z.object({ lang: Lang.default('en') }).parse(req.query);
    const [pool, top] = await Promise.all([
      hidden(lang, rid(req)),
      fetchJson<{ key: string; count: number }[]>(`${up.progress}/stats/top?limit=5`, { requestId: rid(req), breaker: breakers.progress }).catch(() => null),
    ]);
    if (!top) { res.json({ items: [], degraded: ['progress'] }); return; }
    const byKey = new Map(pool.map((p) => [p.key, p]));
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ items: top.flatMap(({ key, count }) => (byKey.has(key) ? [{ ...byKey.get(key)!, count }] : [])) });
  });

  r.get('/health', async (req, res) => {
    const probe = async (name: keyof Upstreams) => {
      const t0 = performance.now();
      try {
        await fetchJson(`${up[name]!}/readyz`, { timeoutMs: 1500, retries: 0, requestId: rid(req) });
        return [name, { status: 'up', ms: Math.round(performance.now() - t0) }] as const;
      } catch {
        return [name, { status: 'down', ms: Math.round(performance.now() - t0) }] as const;
      }
    };
    const services: Record<string, { status: string; ms: number }> = Object.fromEntries(await Promise.all((['content', 'search', 'progress', ...(up.identity ? ['identity' as const] : [])] as const).map(probe)));
    const allUp = Object.values(services).every((s) => s.status === 'up');
    res.status(allUp ? 200 : 503).json({
      status: allUp ? 'ok' : 'degraded',
      gateway: { status: 'up', uptime: Math.round(process.uptime()) },
      services,
      bus: bus?.kind ?? 'none',
      breakers: Object.fromEntries(Object.entries(breakers).map(([k, b]) => [k, b.state])),
    });
  });

  r.get('/openapi.json', (_req, res) => { res.json(openapi); });
  r.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'Below the Surface API' }));

  app.use('/api', r);
  return finalize(app);
}
