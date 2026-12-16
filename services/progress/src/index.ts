import mongoose from 'mongoose';
import { createLogger, env, initTelemetry, observeMongo, start } from '@bts/shared/server';
import { buildApp } from './app';

initTelemetry('progress');
const log = createLogger('progress');
await mongoose.connect(env.str('MONGO_URL', 'mongodb://127.0.0.1:27017'), {
  dbName: env.str('PROGRESS_DB', 'bts_progress'),
  serverSelectionTimeoutMS: 10_000,
  monitorCommands: true,
});
observeMongo(mongoose.connection.getClient());
log.info('connected to MongoDB');

const app = buildApp({ ready: () => mongoose.connection.readyState === 1 });
start(app, env.int('PORT', 4003), () => mongoose.disconnect());
