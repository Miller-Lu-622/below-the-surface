import { z } from 'zod';
import { Lang } from '@bts/shared';
import { createApp, finalize, HttpError } from '@bts/shared/server';
import type { Indexer } from './indexer';

const Query = z.object({ q: z.string().max(100).default(''), lang: Lang.default('en') });

export function buildApp(indexer: Indexer) {
  const app = createApp({ name: 'search' });

  app.get('/', (req, res) => {
    const { q, lang } = Query.parse(req.query);
    const engine = indexer.engine(lang);
    if (!engine) throw new HttpError(503, 'Index is still building');
    const t0 = performance.now();
    const groups = engine.search(q);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({ q, lang, version: indexer.version, tookMs: +(performance.now() - t0).toFixed(2), groups });
  });

  app.get('/status', (_req, res) => {
    res.json({ version: indexer.version, builtAt: indexer.builtAt, docs: indexer.docs });
  });

  return finalize(app, () => indexer.ready);
}
