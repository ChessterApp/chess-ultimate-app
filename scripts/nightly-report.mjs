#!/usr/bin/env node
// Report logic for scripts/nightly-check.sh and scripts/weekly-fix-feat.sh. Pure functions are
// exported for nightly-report.test.mjs; the CLI below only does file I/O around them.
//   nightly-report.mjs vitest <vitest.json>                     → {passed, failed, skipped, failing}
//   nightly-report.mjs playwright <report.json>                 → {passed, failed, flaky, skipped, failing, flakyNames}
//   nightly-report.mjs summary <night-dir> <meta.json>          → writes summary.json + summary.md, prints the one-line summary
//   nightly-report.mjs weekly <gitlog-file> <nightly-root> <today YYYY-MM-DD> <out.md> → writes the report, prints the short text
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const TYPES = ['fix', 'feat', 'chore', 'test', 'refactor', 'docs', 'other'];
const CONVENTIONAL = /^([a-zA-Z]+)(\([^)]*\))?(!)?:\s*\S/;

// `git log --format='%H%x1f%P%x1f%s%x1e'` → [{sha, parents, subject}]
export function parseGitLog(text) {
  return text.split('\x1e').map((r) => r.trim()).filter(Boolean).map((r) => {
    const [sha, parents = '', subject = ''] = r.split('\x1f');
    return { sha, parents: parents.split(' ').filter(Boolean), subject };
  });
}

// One commit → {type, scope, breaking, merge}. Merge commits are not work of their own: they are
// counted apart from the types. Unknown conventional types (perf, ci, build...) count as `other`.
export function classify(commit) {
  if (commit.parents.length > 1 || /^Merge (branch|pull request|remote-tracking) /.test(commit.subject)) {
    return { type: 'merge', scope: null, breaking: false, merge: true };
  }
  const m = CONVENTIONAL.exec(commit.subject);
  if (!m) return { type: 'other', scope: null, breaking: false, merge: false };
  const type = m[1].toLowerCase();
  return {
    type: TYPES.includes(type) ? type : 'other',
    scope: m[2] ? m[2].slice(1, -1) : null,
    breaking: Boolean(m[3]) || /BREAKING CHANGE/.test(commit.subject),
    merge: false,
  };
}

export function tally(commits) {
  const counts = Object.fromEntries(TYPES.map((t) => [t, 0]));
  const fixes = [];
  let merges = 0;
  let breaking = 0;
  for (const c of commits) {
    const k = classify(c);
    if (k.merge) { merges++; continue; }
    counts[k.type]++;
    if (k.breaking) breaking++;
    if (k.type === 'fix') fixes.push({ sha: c.sha.slice(0, 8), subject: c.subject });
  }
  return { counts, fixes, merges, breaking, total: commits.length - merges };
}

export function ratio(fix, feat) {
  if (feat === 0) return fix === 0 ? '0:0' : `${fix}:0 (no feats)`;
  return `${fix}:${feat} (${(fix / feat).toFixed(2)})`;
}

// The 7 UTC dates before `today` (the weekly runs before that night's check).
export function weekDates(today) {
  const t = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, i) => new Date(t - (7 - i) * 86_400_000).toISOString().slice(0, 10));
}

// nights: {date: summary | null}. A missing night is neither a pass nor a fail, it is listed apart.
export function passRate(dates, nights) {
  const ran = dates.filter((d) => nights[d]);
  const passed = ran.filter((d) => nights[d].ok);
  return {
    runs: ran.length,
    passed: passed.length,
    missing: dates.filter((d) => !nights[d]),
    failedDates: ran.filter((d) => !nights[d].ok),
    rate: ran.length ? passed.length / ran.length : null,
  };
}

export function renderWeekly({ today, since, tallied, nightly }) {
  const { counts, fixes, merges, breaking, total } = tallied;
  const pct = nightly.rate === null ? 'n/a' : `${Math.round(nightly.rate * 100)}%`;
  const lines = [
    `# Weekly fix:feat — ${today}`,
    '',
    `origin/main since ${since}: ${total} commits (${merges} merges not counted${breaking ? `, ${breaking} breaking` : ''}).`,
    '',
    `**fix:feat ${ratio(counts.fix, counts.feat)}**`,
    '',
    '| type | commits |',
    '|---|---|',
    ...TYPES.map((t) => `| ${t} | ${counts[t]} |`),
    '',
    `## Nightly checks: ${nightly.passed}/${nightly.runs} passed (${pct})`,
    '',
    nightly.failedDates.length ? `Failed: ${nightly.failedDates.join(', ')}` : 'No failed nights.',
    nightly.missing.length ? `No run: ${nightly.missing.join(', ')}` : '',
    '',
    `## Fix commits (${fixes.length})`,
    '',
    ...(fixes.length ? fixes.map((f) => `- \`${f.sha}\` ${f.subject}`) : ['none']),
    '',
  ];
  const short = `Weekly ${today}: fix:feat ${ratio(counts.fix, counts.feat)}, ${total} commits `
    + `(feat ${counts.feat}, fix ${counts.fix}, chore ${counts.chore}, test ${counts.test}, refactor ${counts.refactor}, docs ${counts.docs}, other ${counts.other}); `
    + `nightly ${nightly.passed}/${nightly.runs} passed${nightly.missing.length ? `, ${nightly.missing.length} nights missing` : ''}`;
  return { markdown: lines.join('\n'), short };
}

// Vitest `--reporter=json` (Jest-compatible).
export function parseVitest(report) {
  const failing = [];
  for (const file of report.testResults || []) {
    for (const a of file.assertionResults || []) {
      if (a.status === 'failed') failing.push(`${path.basename(file.name)} › ${a.fullName || a.title}`);
    }
    // A file that fails to load has no assertions, only a message.
    if (file.status === 'failed' && !(file.assertionResults || []).some((a) => a.status === 'failed')) {
      failing.push(`${path.basename(file.name)} › (file failed: ${String(file.message || '').split('\n')[0].slice(0, 120)})`);
    }
  }
  return {
    passed: report.numPassedTests ?? 0,
    failed: report.numFailedTests ?? 0,
    skipped: (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0),
    failedFiles: report.numFailedTestSuites ?? 0,
    failing,
  };
}

// Playwright JSON reporter. A `flaky` test passed on retry: counted as passed, named apart.
export function parsePlaywright(report) {
  const out = { passed: 0, failed: 0, flaky: 0, skipped: 0, failing: [], flakyNames: [] };
  const walk = (suite, titles) => {
    const here = suite.title && !suite.title.endsWith('.ts') ? [...titles, suite.title] : titles;
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const name = `${t.projectName} › ${spec.file || suite.file} › ${[...here, spec.title].join(' › ')}`;
        if (t.status === 'expected') out.passed++;
        else if (t.status === 'skipped') out.skipped++;
        else if (t.status === 'flaky') { out.passed++; out.flaky++; out.flakyNames.push(name); }
        else { out.failed++; out.failing.push(name); }
      }
    }
    for (const s of suite.suites || []) walk(s, here);
  };
  for (const s of report.suites || []) walk(s, []);
  // Errors outside any test (config, global setup) leave no failing spec but must still fail.
  for (const e of report.errors || []) out.failing.push(`(run error) ${String(e.message || '').split('\n')[0].slice(0, 160)}`);
  return out;
}

// steps: [{name, status: pass|fail|skipped, durationS, counts?, failing?, note?}]
export function summarize(meta, steps) {
  const ok = steps.length > 0 && steps.every((s) => s.status === 'pass');
  const bad = steps.filter((s) => s.status !== 'pass');
  const describe = (s) => {
    const c = s.counts;
    const n = c && c.failed ? ` ${c.failed}/${c.passed + c.failed} failed` : '';
    const first = s.failing && s.failing[0] ? ` (${s.failing[0]}${s.failing.length > 1 ? ` +${s.failing.length - 1}` : ''})` : '';
    return `${s.name} ${s.status}${n}${first || (s.note ? ` (${s.note})` : '')}`;
  };
  const oneLine = ok
    ? `all ${steps.length} steps passed on ${(meta.servedSha || 'unknown').slice(0, 7)}`
    : bad.map(describe).join('; ');
  return { ...meta, ok, oneLine, steps };
}

export function renderNightly(summary) {
  const rows = summary.steps.map((s) => {
    const c = s.counts ? Object.entries(s.counts).map(([k, v]) => `${k} ${v}`).join(', ') : '';
    return `| ${s.name} | ${s.status === 'pass' ? 'pass' : `**${s.status}**`} | ${c} | ${s.durationS}s | ${s.note || ''} |`;
  });
  const failing = summary.steps.filter((s) => s.failing && s.failing.length).flatMap((s) => [
    `### ${s.name}`, '', ...s.failing.map((f) => `- ${f}`), '',
  ]);
  const flaky = summary.steps.filter((s) => s.flakyNames && s.flakyNames.length).flatMap((s) => [
    `### ${s.name} (flaky: passed on retry)`, '', ...s.flakyNames.map((f) => `- ${f}`), '',
  ]);
  return [
    `# Nightly check ${summary.date} — ${summary.ok ? 'PASS' : 'FAIL'}`,
    '',
    `Target ${summary.target}, serving \`${summary.servedSha || 'unknown'}\`. Started ${summary.startedAt}, ${summary.durationS}s total, ${summary.freeGb} GB free.`,
    '',
    summary.ok ? '' : `**${summary.oneLine}**\n`,
    '| step | status | counts | duration | note |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    ...(failing.length ? ['## Failing', '', ...failing] : []),
    ...(flaky.length ? ['## Flaky', '', ...flaky] : []),
  ].join('\n');
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function main([cmd, ...args]) {
  if (cmd === 'vitest' || cmd === 'playwright') {
    const report = readJson(args[0]);
    if (!report) { console.log(JSON.stringify({ error: `no readable report at ${args[0]}` })); return; }
    console.log(JSON.stringify(cmd === 'vitest' ? parseVitest(report) : parsePlaywright(report)));
  } else if (cmd === 'summary') {
    const [dir, metaFile] = args;
    const stepsDir = path.join(dir, 'steps');
    const steps = fs.readdirSync(stepsDir).filter((f) => f.endsWith('.json')).sort()
      .map((f) => readJson(path.join(stepsDir, f))).filter(Boolean);
    const summary = summarize(readJson(metaFile), steps);
    fs.writeFileSync(path.join(dir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'summary.md'), `${renderNightly(summary)}\n`);
    console.log(summary.oneLine);
  } else if (cmd === 'weekly') {
    const [logFile, root, today, outFile] = args;
    const dates = weekDates(today);
    const nights = Object.fromEntries(dates.map((d) => [d, readJson(path.join(root, d, 'summary.json'))]));
    const { markdown, short } = renderWeekly({
      today, since: dates[0], tallied: tally(parseGitLog(fs.readFileSync(logFile, 'utf8'))), nightly: passRate(dates, nights),
    });
    fs.writeFileSync(outFile, `${markdown}\n`);
    console.log(short);
  } else {
    console.error('usage: nightly-report.mjs vitest|playwright|summary|weekly ...');
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
