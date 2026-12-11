#!/usr/bin/env node
// Vercel API helper for deploy.sh's smoke gate (and vercel-auto-assign.sh).
//
//   vercel-gate.mjs wait-ready <sha>             poll until the newest production build of <sha> is
//                                                READY; prints "<deploymentId> <url>". One no-cache
//                                                redeploy on the Turbopack font/cache build error.
//   vercel-gate.mjs alias <deploymentId> <host>…  point hosts (staging.chesster.io …) at a deployment
//   vercel-gate.mjs promote <deploymentId>        make it the production deployment
//   vercel-gate.mjs wait-version <sha> <origin>…  poll <origin>/api/version until every origin serves <sha>
//   vercel-gate.mjs served-sha <origin>           print the sha <origin> serves ("unknown" if none)
//   vercel-gate.mjs auto-assign status|on|off     "auto-assign custom production domains" setting
//
// Needs VERCEL_TOKEN in the env (deploy.sh sources /root/.secrets/vercel.env). Progress goes to
// stderr, results to stdout. The token never appears in output.
import { fileURLToPath } from 'node:url';

const API = 'https://api.vercel.com';
const TEAM_ID = process.env.VERCEL_TEAM_ID || 'team_6FoBro4yL0zJCNICQPZ8Qsjg';
// The "frontend" project owns chesster.io + chess-empire.chesster.io (not "chess-app", which links
// the same repo but serves only its *.vercel.app URL).
const PROJECT_ID = process.env.VERCEL_PROJECT_ID || 'prj_ycg49JAEzpwGdPIAO0FrH0TlVTp8';
const POLL_MS = 15_000;

// Stale Turbopack cache on Vercel breaks next/font/google resolution; a no-cache rebuild of the
// same commit fixes it (seen on 428ffea4, dpl_7YDWZ5wPtxV4u6CLgsqzHTxK9zDJ).
export const FONT_CACHE_SIGNATURES = [
  "Can't resolve '@vercel/turbopack-next/internal/font/google/font'",
  'next/font/google queries have exactly one entry',
];
export const NO_CACHE_LOG_LINE = 'Skipping build cache';

export function isFontCacheError(log) {
  return FONT_CACHE_SIGNATURES.some((s) => log.includes(s));
}

/** Newest production deployment built from `sha`, or null. */
export function latestForSha(deployments, sha) {
  return (
    deployments
      .filter((d) => d.target === 'production' && d.meta?.githubCommitSha === sha)
      .sort((a, b) => b.created - a.created)[0] ?? null
  );
}

/** 'missing' | 'building' | 'ready' | 'error' — list (`state`) and get (`readyState`) shapes. */
export function buildStatus(dep) {
  if (!dep) return 'missing';
  const state = dep.state ?? dep.readyState;
  if (state === 'READY') return 'ready';
  if (state === 'ERROR' || state === 'CANCELED') return 'error';
  return 'building';
}

/** What to do about a failed build: one no-cache retry for the font/cache error, else fail. */
export function onBuildError(log, retried) {
  return !retried && isFontCacheError(log) ? 'retry' : 'fail';
}

export function eventsText(events) {
  return events.map((e) => e.payload?.text ?? e.text ?? '').join('\n');
}

/** 2xx = promoted / promoting. Vercel answers 409 when the deployment already serves production. */
export function promoteOk(status, body) {
  return (status >= 200 && status < 300) || (status === 409 && /already/i.test(body?.error?.message ?? ''));
}

/**
 * Body for an uncached redeploy of `id`. `?forceNew=1` alone skips the build cache; the v13 API
 * rejects a `withCache` property with 400 bad_request (hit 2026-12-11).
 */
export function noCacheRedeployBody(projectId, id) {
  return { name: 'frontend', project: projectId, deploymentId: id, target: 'production' };
}

const log = (msg) => process.stderr.write(`  ${msg}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function vercel(method, path, body) {
  const token = process.env.VERCEL_TOKEN;
  if (!token) throw new Error('VERCEL_TOKEN not set (source /root/.secrets/vercel.env)');
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${API}${path}${sep}teamId=${TEAM_ID}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function vercelOk(method, path, body) {
  const { status, json } = await vercel(method, path, body);
  if (status >= 300) throw new Error(`${method} ${path} → ${status} ${json?.error?.message ?? ''}`);
  return json;
}

async function buildLog(id) {
  return eventsText(await vercelOk('GET', `/v3/deployments/${id}/events?limit=-1`));
}

async function waitReady(sha, timeoutS = 900) {
  const deadline = Date.now() + timeoutS * 1000;
  let retryId = null;
  for (;;) {
    const dep = retryId
      ? await vercelOk('GET', `/v13/deployments/${retryId}`)
      : latestForSha(
          (await vercelOk('GET', `/v6/deployments?projectId=${PROJECT_ID}&target=production&limit=20`)).deployments,
          sha,
        );
    const id = dep?.uid ?? dep?.id;
    const status = buildStatus(dep);
    log(`Vercel ${sha.slice(0, 7)}: ${status === 'missing' ? 'no deployment yet (waiting for the GitHub webhook)' : `${id} ${dep.state ?? dep.readyState}`}`);

    if (status === 'ready') {
      if (retryId && !(await buildLog(id)).includes(NO_CACHE_LOG_LINE)) {
        log(`WARNING: retry ${id} did not log "${NO_CACHE_LOG_LINE}" — the cache may have been reused.`);
      }
      process.stdout.write(`${id} ${dep.url}\n`);
      return;
    }
    if (status === 'error') {
      if (onBuildError(await buildLog(id), Boolean(retryId)) === 'fail') {
        throw new Error(`Vercel build ${id} for ${sha} is ${dep.state ?? dep.readyState} — see the Vercel dashboard.`);
      }
      log(`${id} hit the Turbopack font/cache error — redeploying ${sha.slice(0, 7)} once without build cache.`);
      const redeploy = await vercelOk('POST', '/v13/deployments?forceNew=1', noCacheRedeployBody(PROJECT_ID, id));
      retryId = redeploy.id;
      log(`retry deployment: ${retryId}`);
    }
    if (Date.now() >= deadline) throw new Error(`Vercel not READY on ${sha} after ${timeoutS}s.`);
    await sleep(POLL_MS);
  }
}

async function alias(id, hosts) {
  for (const host of hosts) {
    const { status, json } = await vercel('POST', `/v2/deployments/${id}/aliases`, { alias: host });
    // 409 = already assigned to this deployment.
    if (status >= 300 && status !== 409) throw new Error(`alias ${host} → ${status} ${json?.error?.message ?? ''}`);
    log(`${host} → ${id}${json?.oldDeploymentId ? ` (was ${json.oldDeploymentId})` : ''}`);
  }
}

async function promote(id) {
  const { status, json } = await vercel('POST', `/v10/projects/${PROJECT_ID}/promote/${id}`);
  if (!promoteOk(status, json)) throw new Error(`promote ${id} → ${status} ${json?.error?.message ?? ''}`);
  log(`promote ${id} → HTTP ${status}${json?.error?.message ? ` (${json.error.message})` : ''}`);
}

async function servedSha(origin) {
  try {
    const res = await fetch(`${origin}/api/version?t=${Date.now()}`, { cache: 'no-store' });
    return res.ok ? ((await res.json()).sha ?? 'unknown') : 'unknown';
  } catch {
    return 'unknown';
  }
}

async function waitVersion(sha, origins, timeoutS = 300) {
  const deadline = Date.now() + timeoutS * 1000;
  for (;;) {
    const served = await Promise.all(origins.map(servedSha));
    log(origins.map((o, i) => `${o}=${served[i].slice(0, 7)}`).join('  '));
    if (served.every((s) => s === sha)) return;
    if (Date.now() >= deadline) throw new Error(`not every origin serves ${sha} after ${timeoutS}s.`);
    await sleep(5_000);
  }
}

async function autoAssign(mode) {
  if (mode === 'on' || mode === 'off') {
    await vercelOk('PATCH', `/v9/projects/${PROJECT_ID}`, { autoAssignCustomDomains: mode === 'on' });
  } else if (mode !== 'status') {
    throw new Error('usage: auto-assign status|on|off');
  }
  const project = await vercelOk('GET', `/v9/projects/${PROJECT_ID}`);
  const state = project.autoAssignCustomDomains === false ? 'off' : 'on';
  log(`project ${project.name}: auto-assign custom production domains ${state.toUpperCase()} (last changed by ${project.autoAssignCustomDomainsUpdatedBy ?? 'n/a'})`);
  process.stdout.write(`${state}\n`);
}

const COMMANDS = {
  'wait-ready': ([sha]) => waitReady(sha),
  alias: ([id, ...hosts]) => alias(id, hosts),
  promote: ([id]) => promote(id),
  'wait-version': ([sha, ...origins]) => waitVersion(sha, origins),
  'served-sha': async ([origin]) => process.stdout.write(`${await servedSha(origin)}\n`),
  'auto-assign': ([mode]) => autoAssign(mode),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  if (!COMMANDS[cmd] || args.length === 0) {
    process.stderr.write(`usage: vercel-gate.mjs ${Object.keys(COMMANDS).join('|')} …\n`);
    process.exit(2);
  }
  COMMANDS[cmd](args).catch((err) => {
    process.stderr.write(`ERROR: ${err.message}\n`);
    process.exit(1);
  });
}
