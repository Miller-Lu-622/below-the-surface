import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import { pino, type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { ZodError } from 'zod';
import { currentTraceId, metricsHandler, observeRequests, shutdownTelemetry } from './telemetry';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Not found') => new HttpError(404, what);

export function createLogger(service: string): Logger {
  return pino({
    name: service,
    level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
    base: { service },
    redact: ['req.headers.authorization', 'req.headers.cookie'],
    // every log line written inside a trace carries its id, so logs and traces join up
    mixin: () => { const id = currentTraceId(); return id ? { trace_id: id } : {}; },
  });
}

/** Correlation id: reuse the caller's x-request-id (set by the gateway) or mint one. */
export const requestId: RequestHandler = (req, res, next) => {
  const id = (req.headers['x-request-id'] as string | undefined)?.slice(0, 80) || randomUUID();
  req.headers['x-request-id'] = id;
  res.setHeader('x-request-id', id);
  next();
};

export interface ServiceOptions {
  name: string;
  log?: Logger;
  /** JSON body parsing; the gateway turns it off in front of its proxies. */
  json?: boolean;
}

/** Common middleware every service gets: security headers, request ids, structured logs, health. */
export function createApp({ name, log = createLogger(name), json = true }: ServiceOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.locals.log = log;
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(requestId);
  app.use(observeRequests);
  app.use(pinoHttp({
    logger: log,
    genReqId: (req) => req.headers['x-request-id'] as string,
    customProps: (_req, res) => { const id = res.getHeader('x-trace-id'); return id ? { trace_id: id } : {}; },
    autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
  }));
  if (json) app.use(express.json({ limit: '256kb' }));
  app.get('/healthz', (_req, res) => { res.json({ status: 'ok', service: name, uptime: Math.round(process.uptime()) }); });
  app.get('/metrics', metricsHandler); // Prometheus; not routed publicly (nginx only forwards /api)
  return app;
}

/** Readiness, 404 and error handling; call after the service's own routes. */
export function finalize(app: Express, ready: () => boolean | Promise<boolean> = () => true): Express {
  app.get('/readyz', async (_req, res) => {
    const ok = await ready();
    res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'starting' });
  });
  app.use((_req, _res, next) => next(notFound()));
  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: 'Invalid request', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      return;
    }
    const status = err instanceof HttpError ? err.status : typeof err?.status === 'number' ? err.status : 500;
    if (status >= 500) req.log?.error({ err }, 'request failed');
    res.status(status).json({ error: status >= 500 ? 'Internal error' : err.message, ...(err instanceof HttpError && err.details ? { details: err.details } : {}) });
  };
  app.use(onError);
  return app;
}

/** Listen, and on SIGTERM/SIGINT stop taking requests, run cleanup, then exit. */
export function start(app: Express, port: number, cleanup: () => Promise<void> = async () => {}): Server {
  const log: Logger = app.locals.log;
  const server = app.listen(port, () => log.info({ port }, 'listening'));
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    log.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(async () => {
      try { await cleanup(); await shutdownTelemetry(); } finally { clearTimeout(force); process.exit(0); }
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}

export const env = {
  str: (k: string, fallback?: string): string => {
    const v = process.env[k] ?? fallback;
    if (v === undefined) throw new Error(`Missing environment variable ${k}`);
    return v;
  },
  int: (k: string, fallback: number): number => Number.parseInt(process.env[k] ?? '', 10) || fallback,
};
