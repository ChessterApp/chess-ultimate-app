#!/usr/bin/env node
/**
 * Seed the nav-perf fixtures (see nav-perf-fixtures.mjs). Idempotent.
 * Dry run by default — prints the plan; pass --apply to write.
 *
 *   node scripts/nav-perf-seed.mjs            # plan only
 *   node scripts/nav-perf-seed.mjs --apply    # write (Supabase main + Clerk)
 *
 * Credentials come from backend/.env (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
 * and frontend/.env.local (CLERK_SECRET_KEY); they are never printed.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PERF_ADMIN_EMAIL, PERF_ORG_NAME, PERF_ORG_SLUG, makeClients, planSeed, readEnv, readState, tournamentRow,
} from './nav-perf-fixtures.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = {
  ...readEnv(readFileSync(join(ROOT, 'backend/.env'), 'utf8')),
  ...readEnv(readFileSync(join(ROOT, 'frontend/.env.local'), 'utf8')),
};
const apply = process.argv.includes('--apply');
const { rest, clerk } = makeClients(env);

const state = await readState({ rest, clerk });
const ops = planSeed(state);
console.log(`${apply ? 'Applying' : 'Plan (dry run, pass --apply)'}:`);
for (const o of ops) console.log(' -', o.op);
if (!apply) process.exit(0);

let { adminUserId, org, membership, tournament } = state;
for (const o of ops) {
  switch (o.op) {
    case 'clerk.createUser':
      adminUserId = (await clerk('POST', '/users', {
        email_address: [PERF_ADMIN_EMAIL], first_name: 'Perf', last_name: 'Admin', skip_password_requirement: true,
      })).id;
      break;
    case 'org.insert':
      [org] = await rest('POST', 'organizations', { slug: PERF_ORG_SLUG, name: PERF_ORG_NAME, status: 'active' });
      break;
    case 'member.insert':
      [membership] = await rest('POST', 'organization_members', {
        organization_id: org.id, user_id: adminUserId, role: 'admin',
      });
      break;
    case 'member.setRole':
      await rest('PATCH', `organization_members?id=eq.${membership.id}`, { role: 'admin' });
      break;
    case 'tournament.insert':
      [tournament] = await rest('POST', 'tournaments', tournamentRow({ orgId: org.id, createdBy: adminUserId }));
      break;
    case 'tournament.refreshDates': {
      const { start_date, end_date, registration_deadline } = tournamentRow({ orgId: org.id, createdBy: adminUserId });
      await rest('PATCH', `tournaments?id=eq.${tournament.id}`, { start_date, end_date, registration_deadline, status: 'upcoming' });
      break;
    }
  }
}
console.log(`done: org ${org.id} (https://${PERF_ORG_SLUG}.chesster.io), admin ${adminUserId}, tournament ${tournament.id}`);
