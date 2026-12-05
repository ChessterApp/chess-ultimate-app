'use client';

import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { usePowerSyncContext } from '@/lib/powersync/PowerSyncProvider';
import { INSTANT_LOADING, POWERSYNC_ENABLED } from '@/lib/feature-flags';

interface SyncBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

/**
 * SyncBoundary — shows content instantly from local cache, or a minimal
 * "syncing..." indicator only on the very first load (before PowerSync
 * has populated OPFS). On subsequent visits, children render immediately
 * from the local database with zero loading states.
 *
 * When INSTANT_LOADING is disabled, renders children unconditionally.
 */
export default function SyncBoundary({ children, fallback }: SyncBoundaryProps) {
  if (!INSTANT_LOADING || !POWERSYNC_ENABLED) {
    return <>{children}</>;
  }

  return <SyncBoundaryInner fallback={fallback}>{children}</SyncBoundaryInner>;
}

const noopSubscribe = () => () => {};

/** False while hydrating (matches the server render), true once mounted. */
function useHydrated() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

function SyncBoundaryInner({ children, fallback }: SyncBoundaryProps) {
  const { isReady } = usePowerSyncContext();
  const hydrated = useHydrated();

  // The server has no localStorage and PowerSync is never ready there, so it
  // always renders the fallback. Hydration must render that too — by the time
  // this boundary hydrates, PowerSync may already be ready or the flag set,
  // and rendering children then is a hydration mismatch (React #418).
  const hasEverSynced = hydrated &&
    localStorage.getItem('chesster:initial_sync_done') === 'true';

  // Mark that initial sync has completed
  useEffect(() => {
    if (isReady) localStorage.setItem('chesster:initial_sync_done', 'true');
  }, [isReady]);

  // If we've synced before, render immediately (OPFS has data)
  if (hasEverSynced) {
    return <>{children}</>;
  }

  // First-ever load: wait for PowerSync to be ready
  if (!hydrated || !isReady) {
    return <>{fallback ?? <FirstLoadIndicator />}</>;
  }

  return <>{children}</>;
}

function FirstLoadIndicator() {
  return (
    <div className="flex items-center justify-center min-h-[200px]">
      <div className="flex items-center gap-3 text-gray-400 dark:text-gray-500">
        <div className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
        <span className="text-sm">Syncing your data...</span>
      </div>
    </div>
  );
}
