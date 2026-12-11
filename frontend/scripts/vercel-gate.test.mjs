import { describe, expect, it } from 'vitest';
import {
  buildStatus,
  eventsText,
  isFontCacheError,
  latestForSha,
  noCacheRedeployBody,
  onBuildError,
  promoteOk,
} from './vercel-gate.mjs';

const SHA = '428ffea401a84df41bdcb69f328a81bc9e28febf';
const dep = (uid, created, extra = {}) => ({
  uid,
  created,
  target: 'production',
  state: 'READY',
  meta: { githubCommitSha: SHA },
  ...extra,
});

// Excerpt of the real dpl_7YDWZ5wPtxV4u6CLgsqzHTxK9zDJ build log.
const FONT_LOG = [
  '> Build error occurred',
  'Error: Turbopack build failed with 6 errors:',
  "Error: Module not found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'",
  'next/font/google queries have exactly one entry',
].join('\n');

describe('latestForSha', () => {
  it('picks the newest production deployment of the sha (a READY retry after an ERROR)', () => {
    const list = [dep('old-error', 1, { state: 'ERROR' }), dep('retry', 2), dep('other', 3, { meta: { githubCommitSha: 'x' } })];
    expect(latestForSha(list, SHA).uid).toBe('retry');
  });

  it('ignores preview deployments and returns null when none match', () => {
    expect(latestForSha([dep('preview', 5, { target: null })], SHA)).toBeNull();
    expect(latestForSha([], SHA)).toBeNull();
  });
});

describe('buildStatus', () => {
  it('maps list `state` and get `readyState`', () => {
    expect(buildStatus(null)).toBe('missing');
    expect(buildStatus({ state: 'READY' })).toBe('ready');
    expect(buildStatus({ readyState: 'ERROR' })).toBe('error');
    expect(buildStatus({ state: 'CANCELED' })).toBe('error');
    expect(buildStatus({ readyState: 'BUILDING' })).toBe('building');
    expect(buildStatus({ state: 'QUEUED' })).toBe('building');
  });
});

describe('font/cache error retry', () => {
  it('recognises the Turbopack font signature', () => {
    expect(isFontCacheError(FONT_LOG)).toBe(true);
    expect(isFontCacheError("Type error: Property 'x' does not exist")).toBe(false);
  });

  it('retries the font error exactly once; any other error fails', () => {
    expect(onBuildError(FONT_LOG, false)).toBe('retry');
    expect(onBuildError(FONT_LOG, true)).toBe('fail');
    expect(onBuildError('Command "npm run build" exited with 1', false)).toBe('fail');
  });

  it('joins event texts from both payload and top-level shapes', () => {
    expect(eventsText([{ payload: { text: 'a' } }, { text: 'b' }, {}])).toBe('a\nb\n');
  });
});

describe('promoteOk', () => {
  it('accepts 2xx and the "already the current production deployment" 409', () => {
    expect(promoteOk(201, {})).toBe(true);
    expect(promoteOk(202, {})).toBe(true);
    expect(
      promoteOk(409, { error: { message: 'The provided deploymentId (dpl_x) is already the current production deployment.' } }),
    ).toBe(true);
  });

  it('rejects other failures', () => {
    expect(promoteOk(409, { error: { message: 'conflict' } })).toBe(false);
    expect(promoteOk(422, {})).toBe(false);
    expect(promoteOk(403, { error: { message: 'forbidden' } })).toBe(false);
  });
});

describe('noCacheRedeployBody', () => {
  it('omits withCache, which the v13 API rejects as an additional property', () => {
    const body = noCacheRedeployBody('prj_x', 'dpl_y');
    expect(body).toEqual({ name: 'frontend', project: 'prj_x', deploymentId: 'dpl_y', target: 'production' });
    expect(body).not.toHaveProperty('withCache');
  });
});
