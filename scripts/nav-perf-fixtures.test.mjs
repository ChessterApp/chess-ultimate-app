// node --test scripts/nav-perf-fixtures.test.mjs — pure planning only, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PERF_TOURNAMENT_NAME, planCleanup, planSeed, readEnv, tournamentRow } from './nav-perf-fixtures.mjs';

const EMPTY = { adminUserId: null, org: null, membership: null, tournament: null };
const FULL = { adminUserId: 'user_a', org: { id: 'o1' }, membership: { id: 'm1', role: 'admin' }, tournament: { id: 't1' } };

test('seed from scratch creates everything in dependency order', () => {
  assert.deepEqual(planSeed(EMPTY).map((o) => o.op),
    ['clerk.createUser', 'org.insert', 'member.insert', 'tournament.insert']);
});

test('seed is idempotent: a seeded state only refreshes the tournament dates', () => {
  assert.deepEqual(planSeed(FULL).map((o) => o.op), ['tournament.refreshDates']);
});

test('seed repairs a demoted membership', () => {
  assert.deepEqual(planSeed({ ...FULL, membership: { id: 'm1', role: 'student' } }).map((o) => o.op),
    ['member.setRole', 'tournament.refreshDates']);
});

test('cleanup deletes only marked rows, children first; nothing when absent', () => {
  assert.deepEqual(planCleanup(FULL).map((o) => [o.op, o.id]),
    [['tournament.delete', 't1'], ['member.delete', 'm1'], ['org.delete', 'o1'], ['clerk.deleteUser', 'user_a']]);
  assert.deepEqual(planCleanup(FULL, { deleteUser: false }).map((o) => o.op),
    ['tournament.delete', 'member.delete', 'org.delete']);
  assert.deepEqual(planCleanup(EMPTY), []);
});

test('tournament spans a year from today so every month calendar shows it', () => {
  const row = tournamentRow({ orgId: 'o1', createdBy: 'u', now: new Date('2026-11-30T05:00:00Z') });
  assert.equal(row.name, PERF_TOURNAMENT_NAME);
  assert.equal(row.start_date, '2026-11-30');
  assert.equal(row.end_date, '2027-11-30');
  assert.equal(row.status, 'upcoming');
  assert.equal(row.organizer_org_id, 'o1');
});

test('readEnv parses quoted and exported values', () => {
  assert.deepEqual(readEnv('export A="x"\nB=y\n# c\n'), { A: 'x', B: 'y' });
});
