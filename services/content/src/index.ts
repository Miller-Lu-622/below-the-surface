import mongoose from 'mongoose';
import { connectBus, createLogger, env, start } from '@bts/shared/server';
import { buildApp } from './app';
import { models } from './models';
import { repo } from './repo';

const log = createLogger('content');
const mongoUrl = env.str('MONGO_URL', 'mongodb://127.0.0.1:27017');

await mongoose.connect(mongoUrl, { dbName: env.str('CONTENT_DB', 'bts_content'), serverSelectionTimeoutMS: 10_000 });
log.info('connected to MongoDB');
const bus = await connectBus(process.env.NATS_URL, log);

const app = buildApp({
  repo: repo(models()),
  bus,
  jwtSecret: process.env.JWT_SECRET,
  ready: () => mongoose.connection.readyState === 1,
});

start(app, env.int('PORT', 4001), async () => {
  await bus.close();
  await mongoose.disconnect();
});
