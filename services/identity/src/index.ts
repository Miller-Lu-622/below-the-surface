import mongoose from 'mongoose';
import { createLogger, env, initTelemetry, observeMongo, start } from '@bts/shared/server';
import { buildApp } from './app';
import { models } from './models';
import { loadKeys, userStore } from './users';

initTelemetry('identity');
const log = createLogger('identity');
await mongoose.connect(env.str('MONGO_URL', 'mongodb://127.0.0.1:27017'), {
  dbName: env.str('IDENTITY_DB', 'bts_identity'),
  serverSelectionTimeoutMS: 10_000,
  monitorCommands: true,
});
observeMongo(mongoose.connection.getClient());
log.info('connected to MongoDB');

const m = models();
const users = userStore(m);
const { signer, publicKeys } = await loadKeys(m);

// First start: create the admin from ADMIN_EMAIL / ADMIN_PASSWORD, if given and no user exists yet.
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD && (await users.count()) === 0) {
  await users.create({ email: process.env.ADMIN_EMAIL, name: process.env.ADMIN_NAME ?? 'Admin', role: 'admin', password: process.env.ADMIN_PASSWORD });
  log.info({ email: process.env.ADMIN_EMAIL }, 'created the first admin');
}

const app = buildApp({ users, signer, publicKeys, ready: () => mongoose.connection.readyState === 1 });
start(app, env.int('PORT', 4004), () => mongoose.disconnect());
