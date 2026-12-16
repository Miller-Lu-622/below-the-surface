import mongoose from 'mongoose';
import { connectBus, createLogger, env, initTelemetry, observeMongo, remoteVerifier, start } from '@bts/shared/server';
import { buildApp } from './app';
import { models } from './models';
import { repo } from './repo';

initTelemetry('content');
const log = createLogger('content');
const mongoUrl = env.str('MONGO_URL', 'mongodb://127.0.0.1:27017');

await mongoose.connect(mongoUrl, { dbName: env.str('CONTENT_DB', 'bts_content'), serverSelectionTimeoutMS: 10_000, monitorCommands: true });
observeMongo(mongoose.connection.getClient());
log.info('connected to MongoDB');
const bus = await connectBus(process.env.NATS_URL, log);

const app = buildApp({
  repo: repo(models()),
  bus,
  // tokens come from the identity service; we only ever see its public keys
  verifier: process.env.JWKS_URL ? remoteVerifier(process.env.JWKS_URL) : undefined,
  ready: () => mongoose.connection.readyState === 1,
});

start(app, env.int('PORT', 4001), async () => {
  await bus.close();
  await mongoose.disconnect();
});
