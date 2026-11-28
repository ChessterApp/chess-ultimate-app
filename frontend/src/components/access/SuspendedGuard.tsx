import { Suspense, type ReactNode } from 'react';

async function AwaitGuard({ guard, children }: { guard: Promise<unknown>; children: ReactNode }) {
  await guard;
  return <>{children}</>;
}

/**
 * Runs a layout's server guard inside its own Suspense boundary. A same-segment
 * `loading.tsx` cannot cover an awaiting layout — navigation would block on the
 * guard's round trip — so the layout shows `fallback` at once instead. Children
 * still render only after the guard passes (a guard redirect wins).
 */
export default function SuspendedGuard({
  guard,
  fallback,
  children,
}: {
  guard: Promise<unknown>;
  fallback: ReactNode;
  children: ReactNode;
}) {
  return (
    <Suspense fallback={fallback}>
      <AwaitGuard guard={guard}>{children}</AwaitGuard>
    </Suspense>
  );
}
