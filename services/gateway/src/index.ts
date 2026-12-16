import { connectBus, createLogger, env, initTelemetry, start } from '@bts/shared/server';
import { buildApp } from './app';

initTelemetry('gateway');
const log = createLogger('gateway');
const bus = await connectBus(process.env.NATS_URL, log);

const app = buildApp({
  up: {
    content: env.str('CONTENT_URL', 'http://127.0.0.1:4001'),
    search: env.str('SEARCH_URL', 'http://127.0.0.1:4002'),
    progress: env.str('PROGRESS_URL', 'http://127.0.0.1:4003'),
    identity: env.str('IDENTITY_URL', 'http://127.0.0.1:4004'),
  },
  bus,
  corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  rateLimitPerMin: env.int('RATE_LIMIT_PER_MIN', 300),
});

start(app, env.int('PORT', 4000), () => bus.close());
