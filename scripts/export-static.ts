import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadSeed } from '../services/content/src/seed';

/**
 * Static mode: the GitHub Pages build has no backend, so the web app reads one JSON snapshot
 * (same shape as GET /api/content/snapshot) and runs the shared domain + search code in the browser.
 */
const data = loadSeed('data/seed');
const version = createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 12);
mkdirSync('apps/web/public/data', { recursive: true });
writeFileSync('apps/web/public/data/snapshot.json', JSON.stringify({ version, ...data }));
console.log(`snapshot ${version}: ${data.topics.length} topics → apps/web/public/data/snapshot.json`);
