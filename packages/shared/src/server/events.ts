import { EventEmitter } from 'node:events';
import { connect, headers as natsHeaders, JSONCodec, type NatsConnection } from 'nats';
import { consume, produce } from './telemetry';
import type { Logger } from 'pino';

/** Domain events on the bus. Subjects are dot-separated so consumers can subscribe with `content.>`. */
export const Subjects = {
  topicUpserted: 'content.topic.upserted',
  topicDeleted: 'content.topic.deleted',
  reseeded: 'content.reseeded',
} as const;

export interface ContentEvent { id?: string; version: string; at: string }

export interface Bus {
  readonly kind: 'nats' | 'memory';
  publish(subject: string, data: object): Promise<void>;
  /** `pattern` follows NATS wildcards: `*` one token, `>` the rest. Returns an unsubscribe function. */
  subscribe(pattern: string, handler: (subject: string, data: any) => void | Promise<void>): () => void;
  close(): Promise<void>;
}

const matches = (pattern: string, subject: string) => {
  const p = pattern.split('.'), s = subject.split('.');
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '>') return s.length > i;
    if (p[i] !== '*' && p[i] !== s[i]) return false;
  }
  return p.length === s.length;
};

/** In-process bus: for tests and single-process dev. Events don't cross process boundaries. */
export class MemoryBus implements Bus {
  readonly kind = 'memory' as const;
  private ee = new EventEmitter();
  readonly published: { subject: string; data: any }[] = [];
  async publish(subject: string, data: object) {
    await produce(subject, (carrier) => {
      this.published.push({ subject, data });
      this.ee.emit('msg', subject, data, carrier);
    });
  }
  subscribe(pattern: string, handler: (subject: string, data: any) => void | Promise<void>) {
    const fn = (subject: string, data: any, carrier?: Record<string, string>) => {
      if (matches(pattern, subject)) void consume(subject, carrier, () => handler(subject, data)).catch(() => {});
    };
    this.ee.on('msg', fn);
    return () => { this.ee.off('msg', fn); };
  }
  async close() { this.ee.removeAllListeners(); }
}

class NatsBus implements Bus {
  readonly kind = 'nats' as const;
  private codec = JSONCodec();
  constructor(private nc: NatsConnection, private log: Logger) {}
  /** The trace context rides in NATS message headers (W3C traceparent). */
  async publish(subject: string, data: object) {
    await produce(subject, (carrier) => {
      const h = natsHeaders();
      for (const [k, v] of Object.entries(carrier)) h.set(k, v);
      this.nc.publish(subject, this.codec.encode(data), { headers: h });
    });
  }
  subscribe(pattern: string, handler: (subject: string, data: any) => void | Promise<void>) {
    const sub = this.nc.subscribe(pattern);
    (async () => {
      for await (const m of sub) {
        const carrier: Record<string, string> = {};
        for (const k of m.headers?.keys() ?? []) carrier[k] = m.headers!.get(k);
        try { await consume(m.subject, carrier, () => handler(m.subject, this.codec.decode(m.data))); } catch (err) { this.log.error({ err, subject: m.subject }, 'event handler failed'); }
      }
    })();
    return () => sub.unsubscribe();
  }
  async close() { await this.nc.drain(); }
}

/** NATS when NATS_URL is set (Docker Compose), otherwise an in-process bus with a warning. */
export async function connectBus(url: string | undefined, log: Logger): Promise<Bus> {
  if (!url) {
    log.warn('NATS_URL not set: using in-process event bus; events will not reach other services');
    return new MemoryBus();
  }
  const nc = await connect({ servers: url.split(','), name: log.bindings().service, maxReconnectAttempts: -1, reconnectTimeWait: 1000 });
  log.info({ server: nc.getServer() }, 'connected to NATS');
  (async () => { for await (const s of nc.status()) log.info({ type: s.type }, 'nats status'); })();
  return new NatsBus(nc, log);
}
