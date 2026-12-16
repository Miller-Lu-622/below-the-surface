import { createInterface } from 'node:readline/promises';
import mongoose from 'mongoose';
import { env } from '@bts/shared/server';
import { models } from './models';
import { Password } from './passwords';
import { loadKeys, publicUser, userStore } from './users';

/**
 * npm run user -w services/identity -- add you@example.com admin "Your Name"
 * npm run user -w services/identity -- password you@example.com
 * npm run user -w services/identity -- token you@example.com      (a 2-hour API token for scripts)
 * npm run user -w services/identity -- list
 * Passwords come from BTS_PASSWORD or are typed (not echoed); they never go on the command line.
 */
const [cmd, email, role = 'editor', name] = process.argv.slice(2);

async function askPassword(): Promise<string> {
  if (process.env.BTS_PASSWORD) return process.env.BTS_PASSWORD;
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  (rl as any)._writeToOutput = () => {}; // don't echo
  process.stdout.write('Password (12+ characters): ');
  const pw = await rl.question('');
  rl.close();
  process.stdout.write('\n');
  return Password.parse(pw);
}

await mongoose.connect(env.str('MONGO_URL', 'mongodb://127.0.0.1:27017'), { dbName: env.str('IDENTITY_DB', 'bts_identity') });
const m = models();
const users = userStore(m);
try {
  if (cmd === 'add') {
    if (!email || (role !== 'admin' && role !== 'editor')) throw new Error('usage: add <email> <admin|editor> [name]');
    console.log(publicUser(await users.create({ email, role, name: name ?? email.split('@')[0], password: await askPassword() })));
  } else if (cmd === 'password') {
    if (!(await users.update(email, { password: await askPassword() }))) throw new Error('no such user');
    console.log('password changed');
  } else if (cmd === 'token') {
    const u = await users.get(email);
    if (!u || u.disabled) throw new Error('no such active user');
    console.log(await (await loadKeys(m)).signer.sign({ sub: u._id, role: u.role, name: u.name }));
  } else if (cmd === 'list') {
    console.table((await users.list()).map(publicUser));
  } else {
    throw new Error('commands: add, password, token, list');
  }
} finally {
  await mongoose.disconnect();
}
