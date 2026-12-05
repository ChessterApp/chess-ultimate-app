/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

const ps = vi.hoisted(() => ({ isReady: false }));

vi.mock('@/lib/feature-flags', () => ({ INSTANT_LOADING: true, POWERSYNC_ENABLED: true }));
vi.mock('@/lib/powersync/PowerSyncProvider', () => ({
  usePowerSyncContext: () => ({ database: null, isReady: ps.isReady }),
}));

import SyncBoundary from '../SyncBoundary';

const FLAG = 'chesster:initial_sync_done';
const tree = (
  <SyncBoundary>
    <p>page content</p>
  </SyncBoundary>
);

/** Server-render with no sync state, then hydrate in a browser where `setup` has run. */
async function hydrateAfter(setup: () => void) {
  ps.isReady = false;
  localStorage.clear();
  const container = document.createElement('div');
  container.innerHTML = renderToString(tree);
  expect(container.textContent).toContain('Syncing your data');

  setup();
  const errors: unknown[] = [];
  await act(async () => {
    hydrateRoot(container, tree, { onRecoverableError: (e) => errors.push(e) });
  });
  return { container, errors };
}

describe('SyncBoundary hydration', () => {
  beforeEach(() => localStorage.clear());

  it('does not mismatch when PowerSync is already ready at hydration', async () => {
    const { container, errors } = await hydrateAfter(() => {
      ps.isReady = true;
    });
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('page content');
    expect(localStorage.getItem(FLAG)).toBe('true');
  });

  it('does not mismatch when a previous visit already synced', async () => {
    const { container, errors } = await hydrateAfter(() => {
      localStorage.setItem(FLAG, 'true');
    });
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('page content');
  });

  it('keeps the indicator on a first visit until PowerSync is ready', async () => {
    const { container, errors } = await hydrateAfter(() => {});
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('Syncing your data');
    expect(localStorage.getItem(FLAG)).toBeNull();
  });
});
