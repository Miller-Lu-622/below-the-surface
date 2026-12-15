import { mintToken, type Role } from '@bts/shared/server';

/** Mint an editor/admin token for the write API: npm run token -w services/content -- admin you@example */
const [role = 'editor', sub = 'cli'] = process.argv.slice(2);
const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('Set JWT_SECRET (see .env.example)');
if (role !== 'admin' && role !== 'editor') throw new Error('role must be admin or editor');
console.log(await mintToken(secret, sub, role as Role, '2h'));
