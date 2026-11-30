#!/usr/bin/env node
/**
 * Remove everything nav-perf-seed.mjs created (matched by its markers only).
 * Dry run by default; pass --apply to delete. --keep-user keeps the Clerk user.
 *
 *   node scripts/nav-perf-cleanup.mjs --apply
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeClients, planCleanup, readEnv, readState } from './nav-perf-fixtures.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = {
  ...readEnv(readFileSync(join(ROOT, 'backend/.env'), 'utf8')),
  ...readEnv(readFileSync(join(ROOT, 'frontend/.env.local'), 'utf8')),
};
const apply = process.argv.includes('--apply');
const { rest, clerk } = makeClients(env);

const ops = planCleanup(await readState({ rest, clerk }), { deleteUser: !process.argv.includes('--keep-user') });
console.log(`${apply ? 'Deleting' : 'Plan (dry run, pass --apply)'}:`);
for (const o of ops) console.log(' -', o.op, o.id);
if (!apply) process.exit(0);

for (const o of ops) {
  if (o.op === 'tournament.delete') await rest('DELETE', `tournaments?id=eq.${o.id}`);
  else if (o.op === 'member.delete') await rest('DELETE', `organization_members?id=eq.${o.id}`);
  else if (o.op === 'org.delete') await rest('DELETE', `organizations?id=eq.${o.id}`);
  else if (o.op === 'clerk.deleteUser') await clerk('DELETE', `/users/${o.id}`);
}
console.log('done');
