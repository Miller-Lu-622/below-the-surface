import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Context, type Span } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, SimpleSpanProcessor, TracerProvider, type SpanExporter } from '@opentelemetry/sdk-trace';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import type { RequestHandler } from 'express';
import client from 'prom-client';

/**
 * Observability: OpenTelemetry traces and Prometheus metrics.
 *
 * Instrumentation is explicit, at the seams this system actually has: incoming HTTP, outgoing
 * HTTP (fetch and the gateway's proxy), MongoDB commands and NATS events. Trace context travels as
 * W3C `traceparent` in HTTP headers and in NATS message headers, so one trace follows a write from
 * the gateway, through MongoDB, across the bus, into the search service's rebuild.
 * No exporter configured (tests, local dev) means spans are not recorded, but context still flows.
 */

let provider: TracerProvider | null = null;
let contextReady = false;

export interface TelemetryOptions {
  /** Defaults to OTEL_EXPORTER_OTLP_ENDPOINT, e.g. http://jaeger:4318. */
  endpoint?: string;
  /** For tests: export synchronously to this exporter instead of OTLP. */
  exporter?: SpanExporter;
}

export function initTelemetry(service: string, { endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT, exporter }: TelemetryOptions = {}) {
  if (!contextReady) {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());
    contextReady = true;
  }
  registry.setDefaultLabels({ service });
  const out = exporter ?? (endpoint ? new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }) : null);
  if (!out) return null;
  provider = new TracerProvider({
    resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: service }),
    spanProcessors: [exporter ? new SimpleSpanProcessor({ exporter: out }) : new BatchSpanProcessor({ exporter: out })],
  });
  trace.setGlobalTracerProvider(provider);
  return provider;
}

/** Flush buffered spans; part of graceful shutdown. */
export const shutdownTelemetry = async () => { await provider?.shutdown(); };

export const tracer = () => trace.getTracer('below-the-surface');

/** The current trace id, for logs and response headers; undefined outside a trace. */
export function currentTraceId(): string | undefined {
  const sc = trace.getSpan(context.active())?.spanContext();
  return sc && trace.isSpanContextValid(sc) ? sc.traceId : undefined;
}

const fail = (span: Span, err: unknown) => {
  span.recordException(err as Error);
  span.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error)?.message });
};

/* ---------------------------------------------------------------- metrics */

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

/** Get-or-create, so building an app twice (tests) doesn't register a metric twice. */
function metric<T>(name: string, make: () => T): T {
  return (registry.getSingleMetric(name) as T | undefined) ?? make();
}
export const counter = (name: string, help: string, labelNames: string[] = []) =>
  metric(name, () => new client.Counter({ name, help, labelNames, registers: [registry] }));
export const gauge = (name: string, help: string, labelNames: string[] = [], collect?: (this: client.Gauge) => void) =>
  metric(name, () => new client.Gauge({ name, help, labelNames, registers: [registry], ...(collect ? { collect } : {}) }));
export const histogram = (name: string, help: string, labelNames: string[] = [], buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]) =>
  metric(name, () => new client.Histogram({ name, help, labelNames, buckets, registers: [registry] }));

const httpDuration = () => histogram('http_server_request_duration_seconds', 'Incoming HTTP requests', ['method', 'route', 'status_code']);
const upstreamDuration = () => histogram('bts_upstream_request_duration_seconds', 'Outgoing HTTP calls to other services', ['upstream', 'outcome']);
const dbDuration = () => histogram('bts_mongodb_command_duration_seconds', 'MongoDB commands', ['command', 'collection', 'outcome'], [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 1]);
const eventCount = () => counter('bts_events_total', 'Domain events on the bus', ['subject', 'direction', 'outcome']);

export const metricsHandler: RequestHandler = async (_req, res) => {
  res.type(registry.contentType).send(await registry.metrics());
};

/* ----------------------------------------------------------- incoming HTTP */

const QUIET = new Set(['/healthz', '/readyz', '/metrics']);

/**
 * One SERVER span and one histogram sample per request, both labelled with the route template
 * (`/topics/:id`, not `/topics/rice-metals`) so cardinality stays bounded.
 */
export const observeRequests: RequestHandler = (req, res, next) => {
  if (QUIET.has(req.path)) return next();
  const parent = propagation.extract(context.active(), req.headers);
  const span = tracer().startSpan(req.method, {
    kind: SpanKind.SERVER,
    attributes: { 'http.request.method': req.method, 'url.path': req.originalUrl.split('?')[0], 'user_agent.original': req.headers['user-agent'] ?? '' },
  }, parent);
  const traceId = span.spanContext().traceId;
  if (trace.isSpanContextValid(span.spanContext())) res.setHeader('x-trace-id', traceId);
  const stop = httpDuration().startTimer({ method: req.method });
  res.on('finish', () => {
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.baseUrl || 'unmatched';
    span.updateName(`${req.method} ${route}`);
    span.setAttributes({ 'http.route': route, 'http.response.status_code': res.statusCode });
    if (res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
    stop({ route, status_code: String(res.statusCode) });
  });
  context.with(trace.setSpan(parent, span), next);
};

/* ----------------------------------------------------------- outgoing HTTP */

/** fetch() inside a CLIENT span, with `traceparent` injected; records the upstream histogram. */
export async function tracedFetch(url: string, init: RequestInit & { upstream?: string } = {}): Promise<Response> {
  const { upstream = new URL(url).host, ...rest } = init;
  const method = rest.method ?? 'GET';
  const stop = upstreamDuration().startTimer({ upstream });
  return tracer().startActiveSpan(`${method} ${upstream}${new URL(url).pathname}`, {
    kind: SpanKind.CLIENT,
    attributes: { 'http.request.method': method, 'url.full': url, 'server.address': new URL(url).hostname },
  }, async (span) => {
    const headers: Record<string, string> = { ...(rest.headers as Record<string, string>) };
    propagation.inject(context.active(), headers);
    try {
      const res = await fetch(url, { ...rest, headers });
      span.setAttribute('http.response.status_code', res.status);
      if (res.status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      stop({ outcome: res.ok || res.status === 304 ? 'ok' : `http_${res.status}` });
      return res;
    } catch (err) {
      fail(span, err);
      stop({ outcome: (err as Error)?.name === 'TimeoutError' ? 'timeout' : 'error' });
      throw err;
    } finally {
      span.end();
    }
  });
}

/**
 * For the gateway's reverse proxy: a CLIENT span around the proxied call (ended when the response
 * finishes) and the trace context to inject into the proxied request.
 */
export function proxySpan(upstream: string): RequestHandler {
  return (req, res, next) => {
    const span = tracer().startSpan(`proxy ${upstream}`, { kind: SpanKind.CLIENT, attributes: { 'peer.service': upstream, 'url.path': req.originalUrl.split('?')[0] } });
    const stop = upstreamDuration().startTimer({ upstream });
    res.on('finish', () => {
      span.setAttribute('http.response.status_code', res.statusCode);
      if (res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
      stop({ outcome: res.statusCode < 500 ? 'ok' : `http_${res.statusCode}` });
    });
    context.with(trace.setSpan(context.active(), span), next);
  };
}
/** Headers that carry the active trace, for code that builds requests itself. */
export function traceHeaders(): Record<string, string> {
  const h: Record<string, string> = {};
  propagation.inject(context.active(), h);
  return h;
}

/* ------------------------------------------------------------------ MongoDB */

interface CommandEvents { on(event: string, listener: (e: any) => void): unknown }
const QUIET_COMMANDS = new Set(['hello', 'isMaster', 'ismaster', 'ping', 'saslStart', 'saslContinue', 'endSessions', 'buildInfo', 'killCursors']);

/**
 * Spans and timings from the MongoDB driver's command monitoring (connect with
 * `monitorCommands: true`). Only commands issued inside a trace get a span, so start-up work such
 * as index builds doesn't create orphan traces; every command is timed.
 */
export function observeMongo(client: CommandEvents) {
  const open = new Map<string, { span?: Span; command: string; collection: string }>();
  const key = (e: any) => `${e.connectionId}:${e.requestId}`;
  client.on('commandStarted', (e) => {
    if (QUIET_COMMANDS.has(e.commandName)) return;
    const target = e.command?.[e.commandName];
    const collection = typeof target === 'string' ? target : '';
    const inTrace = !!trace.getSpan(context.active());
    const span = inTrace
      ? tracer().startSpan(`mongodb ${e.commandName}${collection ? ` ${collection}` : ''}`, {
        kind: SpanKind.CLIENT,
        attributes: { 'db.system.name': 'mongodb', 'db.namespace': e.databaseName, 'db.operation.name': e.commandName, 'db.collection.name': collection },
      })
      : undefined;
    open.set(key(e), { span, command: e.commandName, collection });
  });
  const done = (outcome: 'ok' | 'error') => (e: any) => {
    const o = open.get(key(e));
    if (!o) return;
    open.delete(key(e));
    if (o.span) {
      if (outcome === 'error') o.span.setStatus({ code: SpanStatusCode.ERROR, message: e.failure?.message });
      o.span.end();
    }
    dbDuration().observe({ command: o.command, collection: o.collection, outcome }, (e.duration ?? 0) / 1000);
  };
  client.on('commandSucceeded', done('ok'));
  client.on('commandFailed', done('error'));
}

/* ------------------------------------------------------------------- events */

/** Run `send` inside a PRODUCER span; it receives the headers that carry the trace across the bus. */
export async function produce(subject: string, send: (carrier: Record<string, string>) => void | Promise<void>) {
  return tracer().startActiveSpan(`publish ${subject}`, { kind: SpanKind.PRODUCER, attributes: { 'messaging.system': 'nats', 'messaging.destination.name': subject, 'messaging.operation.type': 'send' } }, async (span) => {
    const carrier: Record<string, string> = {};
    propagation.inject(context.active(), carrier);
    try {
      await send(carrier);
      eventCount().inc({ subject, direction: 'out', outcome: 'ok' });
    } catch (err) {
      fail(span, err);
      eventCount().inc({ subject, direction: 'out', outcome: 'error' });
      throw err;
    } finally {
      span.end();
    }
  });
}

/** Run an event handler inside a CONSUMER span that continues the producer's trace. */
export async function consume(subject: string, carrier: Record<string, string> | undefined, handle: () => void | Promise<void>) {
  const parent: Context = carrier ? propagation.extract(ROOT_CONTEXT, carrier) : ROOT_CONTEXT;
  const span = tracer().startSpan(`process ${subject}`, { kind: SpanKind.CONSUMER, attributes: { 'messaging.system': 'nats', 'messaging.destination.name': subject, 'messaging.operation.type': 'process' } }, parent);
  try {
    await context.with(trace.setSpan(parent, span), handle);
    eventCount().inc({ subject, direction: 'in', outcome: 'ok' });
  } catch (err) {
    fail(span, err);
    eventCount().inc({ subject, direction: 'in', outcome: 'error' });
    throw err;
  } finally {
    span.end();
  }
}
