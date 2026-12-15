import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Vitest global setup: use MONGO_URL if given (CI runs a mongo service container);
 * otherwise start a throwaway local mongod on a free port and remove it afterwards.
 */
let proc: ChildProcess | undefined;
let dir: string | undefined;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => resolve(p)); });
  });

export async function setup() {
  process.env.NODE_ENV = 'test';
  if (process.env.MONGO_URL) return;
  const port = await freePort();
  dir = mkdtempSync(join(tmpdir(), 'bts-mongo-'));
  proc = spawn('mongod', ['--dbpath', dir, '--port', String(port), '--bind_ip', '127.0.0.1', '--quiet'], { stdio: 'ignore' });
  proc.on('error', (e) => { throw new Error(`Could not start mongod (${e.message}). Install MongoDB or set MONGO_URL.`); });
  const url = `mongodb://127.0.0.1:${port}`;
  const { MongoClient } = await import('mongodb');
  for (let i = 0; ; i++) {
    try { const c = await MongoClient.connect(url, { serverSelectionTimeoutMS: 300 }); await c.close(); break; }
    catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 250)); }
  }
  process.env.MONGO_URL = url;
}

export async function teardown() {
  proc?.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  if (dir) rmSync(dir, { recursive: true, force: true });
}
