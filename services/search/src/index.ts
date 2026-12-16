import type { Snapshot } from '@bts/shared';
import { connectBus, createLogger, env, HttpError, initTelemetry, start, tracedFetch } from '@bts/shared/server';
import { buildApp } from './app';
import { Indexer } from './indexer';

initTelemetry('search');
const log = createLogger('search');
const contentUrl = env.str('CONTENT_URL', 'http://127.0.0.1:4001');

/** Conditional fetch of the snapshot: a 304 means the index is already current. */
async function load(etag?: string): Promise<Snapshot | 'not-modified'> {
  const res = await tracedFetch(`${contentUrl}/snapshot`, {
    upstream: 'content',
    headers: etag ? { 'if-none-match': `"${etag}"` } : {},
    signal: AbortSignal.timeout(5000),
  });
  if (res.status === 304) return 'not-modified';
  if (!res.ok) throw new HttpError(502, `content answered ${res.status}`);
  return (await res.json()) as Snapshot;
}

const indexer = new Indexer(load, log);
const bus = await connectBus(process.env.NATS_URL, log);
const unsubscribe = bus.subscribe('content.>', (subject, data) => {
  log.info({ subject, version: data?.version }, 'content changed; rebuilding');
  indexer.schedule();
});

// Safety net for missed events (bus down, service restarted): cheap conditional poll.
const poll = setInterval(() => indexer.refresh().catch(() => {}), env.int('REFRESH_MS', 5 * 60_000));
poll.unref();

const app = buildApp(indexer);
start(app, env.int('PORT', 4002), async () => {
  clearInterval(poll);
  unsubscribe();
  await bus.close();
});
void indexer.warmUp();
