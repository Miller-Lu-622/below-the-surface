import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import { SpanKind } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp, fetchJson, finalize, initTelemetry, MemoryBus, observeMongo, registry, tracer } from '../src/server';

const spans = new InMemorySpanExporter();
initTelemetry('test', { exporter: spans });
beforeEach(() => spans.reset());

const byName = (name: string) => {
  const s = spans.getFinishedSpans().find((x) => x.name === name);
  if (!s) throw new Error(`no span "${name}" in ${spans.getFinishedSpans().map((x) => x.name).join(', ')}`);
  return s;
};

describe('distributed tracing over HTTP', () => {
  const upstream = finalize((() => { const a = createApp({ name: 'up' }); a.get('/items/:id', (req, res) => { res.json({ id: req.params.id }); }); return a; })());
  let server: ReturnType<typeof upstream.listen>;
  let base = '';
  beforeAll(async () => { server = upstream.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
  afterAll(() => { server.close(); });

  const front = finalize((() => {
    const a = createApp({ name: 'front' });
    a.get('/view/:id', async (req, res) => { res.json(await fetchJson(`${base}/items/${req.params.id}`)); });
    return a;
  })());

  it('continues one trace from the front service, through the call, into the upstream', async () => {
    const res = await request(front).get('/view/42').expect(200);
    const server = byName('GET /view/:id');
    const client = spans.getFinishedSpans().find((s) => s.kind === SpanKind.CLIENT)!;
    const inner = byName('GET /items/:id');

    expect(res.headers['x-trace-id']).toBe(server.spanContext().traceId);
    expect(new Set([server, client, inner].map((s) => s.spanContext().traceId)).size).toBe(1);
    expect(client.parentSpanContext?.spanId).toBe(server.spanContext().spanId);
    expect(inner.parentSpanContext?.spanId).toBe(client.spanContext().spanId);
    expect(inner.attributes['http.route']).toBe('/items/:id');
  });

  it('keeps health checks and metrics scrapes out of the traces', async () => {
    await request(front).get('/healthz').expect(200);
    await request(front).get('/metrics').expect(200);
    expect(spans.getFinishedSpans()).toHaveLength(0);
  });

  it('exports Prometheus metrics labelled by route template, not by URL', async () => {
    await request(front).get('/view/7').expect(200);
    const text = (await request(front).get('/metrics').expect(200)).text;
    expect(text).toMatch(/http_server_request_duration_seconds_count\{[^}]*route="\/items\/:id"[^}]*\} \d+/);
    expect(text).not.toContain('route="/items/7"');
    expect(text).toContain('bts_upstream_request_duration_seconds_bucket');
    expect(text).toContain('process_cpu_user_seconds_total');
  });
});

describe('tracing across the event bus', () => {
  it('the consumer continues the producer’s trace', async () => {
    const bus = new MemoryBus();
    const got = new Promise<void>((done) => bus.subscribe('content.>', () => { tracer().startSpan('handler work').end(); done(); }));
    await tracer().startActiveSpan('write', async (root) => { await bus.publish('content.topic.upserted', { id: 'x' }); root.end(); });
    await got;
    await new Promise((r) => setTimeout(r, 0));

    const write = byName('write');
    const pub = byName('publish content.topic.upserted');
    const proc = byName('process content.topic.upserted');
    expect(pub.parentSpanContext?.spanId).toBe(write.spanContext().spanId);
    expect(proc.parentSpanContext?.spanId).toBe(pub.spanContext().spanId);
    expect(proc.spanContext().traceId).toBe(write.spanContext().traceId);
    expect(byName('handler work').parentSpanContext?.spanId).toBe(proc.spanContext().spanId);
    expect(await registry.getSingleMetricAsString('bts_events_total')).toMatch(/subject="content.topic.upserted",direction="in",outcome="ok"/);
  });
});

describe('MongoDB command spans', () => {
  it('turns driver command events inside a trace into spans, and ignores handshakes', () => {
    const driver = new EventEmitter();
    observeMongo(driver);
    tracer().startActiveSpan('request', (root) => {
      driver.emit('commandStarted', { connectionId: 1, requestId: 1, commandName: 'find', command: { find: 'topics' }, databaseName: 'bts' });
      driver.emit('commandStarted', { connectionId: 1, requestId: 2, commandName: 'hello', command: {}, databaseName: 'admin' });
      root.end();
    });
    driver.emit('commandSucceeded', { connectionId: 1, requestId: 1, duration: 3 });
    driver.emit('commandSucceeded', { connectionId: 1, requestId: 2, duration: 1 });
    const find = byName('mongodb find topics');
    expect(find.attributes['db.collection.name']).toBe('topics');
    expect(find.parentSpanContext?.spanId).toBe(byName('request').spanContext().spanId);
    expect(spans.getFinishedSpans().some((s) => s.name.includes('hello'))).toBe(false);
  });

  it('does not start orphan traces for commands outside a request', () => {
    const driver = new EventEmitter();
    observeMongo(driver);
    driver.emit('commandStarted', { connectionId: 2, requestId: 9, commandName: 'createIndexes', command: { createIndexes: 'topics' }, databaseName: 'bts' });
    driver.emit('commandSucceeded', { connectionId: 2, requestId: 9, duration: 5 });
    expect(spans.getFinishedSpans()).toHaveLength(0);
  });
});
