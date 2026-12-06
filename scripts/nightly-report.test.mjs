// node --test scripts/nightly-report.test.mjs — pure parsing only, no git, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classify, parseGitLog, parsePlaywright, parseVitest, passRate, ratio, renderNightly, renderWeekly,
  summarize, tally, weekDates,
} from './nightly-report.mjs';

const c = (subject, parents = ['p1']) => ({ sha: 'abcdef0123456789', parents, subject });

test('parseGitLog splits %H%x1f%P%x1f%s%x1e records, merges keep both parents', () => {
  const log = 'aaa\x1fp1\x1ffix(auth): x\x1e\nbbb\x1fp1 p2\x1fMerge branch \'x\'\x1e\nccc\x1f\x1finitial\x1e\n';
  assert.deepEqual(parseGitLog(log), [
    { sha: 'aaa', parents: ['p1'], subject: 'fix(auth): x' },
    { sha: 'bbb', parents: ['p1', 'p2'], subject: "Merge branch 'x'" },
    { sha: 'ccc', parents: [], subject: 'initial' },
  ]);
  assert.deepEqual(parseGitLog(''), []);
});

test('classify: plain, scoped, breaking, uppercase, unknown and non-conventional types', () => {
  assert.equal(classify(c('fix: typo')).type, 'fix');
  assert.deepEqual(classify(c('fix(auth): mount Clerk form')), { type: 'fix', scope: 'auth', breaking: false, merge: false });
  assert.deepEqual(classify(c('feat(api)!: drop v1')), { type: 'feat', scope: 'api', breaking: true, merge: false });
  assert.equal(classify(c('feat!: drop v1')).breaking, true);
  assert.equal(classify(c('Feat: capitalised')).type, 'feat');
  assert.equal(classify(c('perf(nav): faster')).type, 'other');
  assert.equal(classify(c('ci: nightly')).type, 'other');
  assert.equal(classify(c('Update README.md')).type, 'other');
  assert.equal(classify(c('fixed the board')).type, 'other');
  assert.equal(classify(c('fix:')).type, 'other', 'type with no description is not conventional');
  assert.equal(classify(c('feat(scope with space): ok')).scope, 'scope with space');
});

test('classify: merge commits by parent count or by subject', () => {
  assert.equal(classify(c('fix: looks like a fix', ['a', 'b'])).merge, true);
  assert.equal(classify(c('Merge pull request #12 from x/y')).merge, true);
  assert.equal(classify(c("Merge branch 'main' of github.com:x/y")).merge, true);
  assert.equal(classify(c('Merged queue handling')).merge, false);
});

test('tally counts types, excludes merges, lists fixes with short shas', () => {
  const t = tally([
    c('fix(auth): a'), c('fix: b'), c('feat(play): c'), c('feat!: d'), c('chore(verify): e'),
    c('test(e2e): f'), c('refactor: g'), c('docs: h'), c('wip'), c('Merge branch x', ['a', 'b']),
  ]);
  assert.deepEqual(t.counts, { fix: 2, feat: 2, chore: 1, test: 1, refactor: 1, docs: 1, other: 1 });
  assert.equal(t.merges, 1);
  assert.equal(t.total, 9);
  assert.equal(t.breaking, 1);
  assert.deepEqual(t.fixes, [{ sha: 'abcdef01', subject: 'fix(auth): a' }, { sha: 'abcdef01', subject: 'fix: b' }]);
});

test('ratio handles zero feats', () => {
  assert.equal(ratio(3, 6), '3:6 (0.50)');
  assert.equal(ratio(4, 0), '4:0 (no feats)');
  assert.equal(ratio(0, 0), '0:0');
});

test('weekDates are the 7 UTC dates before today, across a month boundary', () => {
  assert.deepEqual(weekDates('2026-12-03'), [
    '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02',
  ]);
});

test('passRate ignores missing nights and names failed ones', () => {
  const dates = weekDates('2026-12-07');
  const r = passRate(dates, { '2026-11-30': { ok: true }, '2026-12-01': { ok: false }, '2026-12-02': { ok: true } });
  assert.equal(r.runs, 3);
  assert.equal(r.passed, 2);
  assert.deepEqual(r.failedDates, ['2026-12-01']);
  assert.equal(r.missing.length, 4);
  assert.equal(passRate(dates, {}).rate, null);
});

test('renderWeekly: markdown has the table and fixes, short text is one line', () => {
  const tallied = tally([c('fix(auth): a'), c('feat: b'), c('feat: c')]);
  const { markdown, short } = renderWeekly({
    today: '2026-12-07', since: '2026-11-30', tallied, nightly: passRate(weekDates('2026-12-07'), { '2026-12-06': { ok: true } }),
  });
  assert.match(markdown, /\*\*fix:feat 1:2 \(0\.50\)\*\*/);
  assert.match(markdown, /\| feat \| 2 \|/);
  assert.match(markdown, /- `abcdef01` fix\(auth\): a/);
  assert.match(markdown, /Nightly checks: 1\/1 passed \(100%\)/);
  assert.doesNotMatch(short, /\n/);
  assert.match(short, /fix:feat 1:2 \(0\.50\), 3 commits .* nightly 1\/1 passed, 6 nights missing$/);
});

test('parseVitest: counts, failing names, and files that failed to load', () => {
  const r = parseVitest({
    numPassedTests: 10, numFailedTests: 1, numPendingTests: 2, numTodoTests: 1, numFailedTestSuites: 2,
    testResults: [
      { name: '/x/src/a.test.ts', status: 'failed', assertionResults: [
        { status: 'passed', fullName: 'a ok' }, { status: 'failed', fullName: 'a breaks' }] },
      { name: '/x/src/b.test.ts', status: 'failed', message: 'Cannot find module\nstack', assertionResults: [] },
    ],
  });
  assert.deepEqual(r, {
    passed: 10, failed: 1, skipped: 3, failedFiles: 2,
    failing: ['a.test.ts › a breaks', 'b.test.ts › (file failed: Cannot find module)'],
  });
});

test('parsePlaywright: nested suites, flaky counts as passed, run errors fail', () => {
  const r = parsePlaywright({
    suites: [{
      title: 'pages.spec.ts', file: 'pages.spec.ts', specs: [
        { title: '/ loads', file: 'pages.spec.ts', tests: [{ projectName: 'apex', status: 'expected' }] },
        { title: '/learn loads', file: 'pages.spec.ts', tests: [{ projectName: 'apex', status: 'flaky' }] },
      ],
      suites: [{ title: 'logged in', specs: [
        { title: '/profile', file: 'pages.spec.ts', tests: [{ projectName: 'auth', status: 'unexpected' }] },
        { title: '/coach', file: 'pages.spec.ts', tests: [{ projectName: 'auth', status: 'skipped' }] },
      ] }],
    }],
    errors: [{ message: 'globalSetup threw\nat x' }],
  });
  assert.equal(r.passed, 2);
  assert.equal(r.flaky, 1);
  assert.equal(r.failed, 1);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.flakyNames, ['apex › pages.spec.ts › /learn loads']);
  assert.deepEqual(r.failing, ['auth › pages.spec.ts › logged in › /profile', '(run error) globalSetup threw']);
});

test('summarize: ok only when every step passes; one-line names the failures', () => {
  const meta = { date: '2026-12-06', target: 'https://chesster.io', servedSha: 'ee75e8a2ffff', startedAt: 't', durationS: 1, freeGb: 15 };
  const pass = { name: 'unit', status: 'pass', durationS: 1, counts: { passed: 5, failed: 0 } };
  assert.equal(summarize(meta, [pass]).oneLine, 'all 1 steps passed on ee75e8a');
  assert.equal(summarize(meta, []).ok, false);
  const s = summarize(meta, [pass,
    { name: 'smoke', status: 'fail', durationS: 2, counts: { passed: 12, failed: 2 }, failing: ['apex › a', 'ce › b'] },
    { name: 'verify', status: 'skipped', durationS: 0, note: 'low disk: 3 GB free' }]);
  assert.equal(s.ok, false);
  assert.equal(s.oneLine, 'smoke fail 2/14 failed (apex › a +1); verify skipped (low disk: 3 GB free)');
  const md = renderNightly(s);
  assert.match(md, /^# Nightly check 2026-12-06 — FAIL/);
  assert.match(md, /\| smoke \| \*\*fail\*\* \| passed 12, failed 2 \| 2s \|/);
  assert.match(md, /### smoke\n\n- apex › a\n- ce › b/);
});
