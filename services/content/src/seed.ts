import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { Snapshot } from '@bts/shared';
import { connectBus, createLogger, env, Subjects } from '@bts/shared/server';
import { models } from './models';
import { repo } from './repo';

/** Load data/seed/*.json, validate it against the shared schemas, and sync it into MongoDB. */
export function loadSeed(dir = process.env.SEED_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/seed')) {
  const read = (n: string) => JSON.parse(readFileSync(resolve(dir, `${n}.json`), 'utf8'));
  const data = Snapshot.omit({ version: true }).parse({
    fields: read('fields'),
    topics: read('topics'),
    situations: read('situations'),
    changelog: read('changelog'),
  });
  // referential checks the schema can't express
  const fields = new Set(data.fields.map((f) => f._id));
  const topics = new Set(data.topics.map((t) => t._id));
  for (const t of data.topics) if (!fields.has(t.field)) throw new Error(`Topic ${t._id}: unknown field ${t.field}`);
  for (const s of data.situations) for (const t of s.topics) if (!topics.has(t)) throw new Error(`Situation ${s._id}: unknown topic ${t}`);
  return data;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const log = createLogger('seed');
  const data = loadSeed();
  await mongoose.connect(env.str('MONGO_URL', 'mongodb://127.0.0.1:27017'), { dbName: env.str('CONTENT_DB', 'bts_content') });
  const r = repo(models());
  await r.replaceAll(data);
  const version = await r.version();
  const bus = await connectBus(process.env.NATS_URL, log);
  await bus.publish(Subjects.reseeded, { version, at: new Date().toISOString() });
  await bus.close();
  log.info({ fields: data.fields.length, topics: data.topics.length, situations: data.situations.length, version }, 'seeded');
  await mongoose.disconnect();
}
