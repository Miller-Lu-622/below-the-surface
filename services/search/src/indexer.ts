import { LANGS, SearchEngine, searchDocs, type Lang, type Snapshot } from '@bts/shared';
import type { Logger } from 'pino';
import { gauge, histogram } from '@bts/shared/server';

const rebuildSeconds = histogram('bts_search_rebuild_duration_seconds', 'Time to rebuild the search index from a snapshot', [], [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5]);

/**
 * Owns the search read model. It holds no database: the index is rebuilt from the content
 * service's snapshot at start-up and whenever a content event arrives (eventual consistency).
 */
export class Indexer {
  private engines: Partial<Record<Lang, SearchEngine>> = {};
  version: string | null = null;
  builtAt: string | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(private load: (etag?: string) => Promise<Snapshot | 'not-modified'>, private log: Logger) {
    const self = this;
    gauge('bts_search_index_documents', 'Documents in the search index, both languages', [], function () { this.set(self.docs); });
  }

  get ready() { return this.version !== null; }
  engine(lang: Lang) { return this.engines[lang]; }
  get docs() { return LANGS.reduce((n, l) => n + (this.engines[l]?.size ?? 0), 0); }

  async refresh(): Promise<boolean> {
    const t0 = performance.now();
    const snap = await this.load(this.version ?? undefined);
    if (snap === 'not-modified') return false;
    const next: Partial<Record<Lang, SearchEngine>> = {};
    for (const lang of LANGS) next[lang] = new SearchEngine(searchDocs(snap, lang));
    this.engines = next; // swap atomically: queries never see a half-built index
    this.version = snap.version;
    this.builtAt = new Date().toISOString();
    rebuildSeconds.observe((performance.now() - t0) / 1000);
    this.log.info({ version: snap.version, docs: this.docs, ms: Math.round(performance.now() - t0) }, 'index rebuilt');
    return true;
  }

  /** Coalesce bursts of events into one rebuild. */
  schedule(delayMs = 250) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.refresh().catch((err) => this.log.error({ err }, 'rebuild failed')); }, delayMs);
  }

  /** Keep retrying until the content service answers; services start in any order. */
  async warmUp(maxDelayMs = 15_000) {
    for (let delay = 500; !this.ready; delay = Math.min(delay * 2, maxDelayMs)) {
      try { await this.refresh(); } catch (err) {
        this.log.warn({ err: (err as Error).message, retryInMs: delay }, 'content not reachable yet');
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
}
