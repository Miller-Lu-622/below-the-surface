import { HttpError } from './service';
import { tracedFetch } from './telemetry';

/**
 * Circuit breaker: after `threshold` consecutive failures the circuit opens and calls fail fast
 * for `cooldownMs`; then one trial call is let through (half-open) to decide whether to close it.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  constructor(readonly name: string, private threshold = 3, private cooldownMs = 10_000, private now = () => Date.now()) {}

  get state(): 'closed' | 'open' | 'half-open' {
    if (this.failures < this.threshold) return 'closed';
    return this.now() - this.openedAt >= this.cooldownMs ? 'half-open' : 'open';
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'open') throw new HttpError(503, `${this.name} unavailable (circuit open)`);
    try {
      const out = await fn();
      this.failures = 0;
      return out;
    } catch (err) {
      this.failures++;
      if (this.failures >= this.threshold) this.openedAt = this.now();
      throw err;
    }
  }
}

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
  requestId?: string;
  breaker?: CircuitBreaker;
}

/** JSON fetch with a timeout, retries with backoff on network/5xx errors, and an optional breaker. */
export async function fetchJson<T>(url: string, { timeoutMs = 2000, retries = 1, requestId, breaker, headers, ...init }: FetchOptions = {}): Promise<T> {
  const once = async (): Promise<T> => {
    const res = await tracedFetch(url, {
      ...init,
      upstream: breaker?.name,
      headers: { accept: 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}), ...(headers as Record<string, string>) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new HttpError(res.status >= 500 ? 502 : res.status, `${new URL(url).pathname} answered ${res.status}`);
    return (await res.json()) as T;
  };
  const attempt = async (): Promise<T> => {
    for (let i = 0; ; i++) {
      try {
        return await once();
      } catch (err) {
        const retryable = !(err instanceof HttpError) || err.status >= 500;
        if (i >= retries || !retryable) throw err instanceof HttpError ? err : new HttpError(502, `upstream error: ${(err as Error).message}`);
        await new Promise((r) => setTimeout(r, 100 * 2 ** i));
      }
    }
  };
  return breaker ? breaker.run(attempt) : attempt();
}
