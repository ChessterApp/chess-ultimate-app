import { useSyncExternalStore } from 'react'

const noopSubscribe = () => () => {}

/** False while hydrating (matches the server render), true once mounted. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false)
}
