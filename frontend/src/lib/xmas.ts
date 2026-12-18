/**
 * Holiday snowfall: when it shows, and the logo burst signal.
 * The canvas itself is lazy-loaded (components/xmas/Snowfall) so none of the
 * drawing code ships in the shared bundle.
 */

export const XMAS_STORAGE_KEY = 'chesster:xmas';
export const XMAS_BURST_EVENT = 'chesster:xmas-burst';
/** Per-device opt-in for the snowfall (localStorage): off until the user taps the ❄️ toggle. */
export const SNOW_PREF_KEY = 'chesster:snow';
export const SNOW_PREF_EVENT = 'chesster:snow-pref';

export type XmasOverride = 'on' | 'off' | null;

/** Dec 13 00:00 through Jan 7 23:59, in the user's local time (Dec 13 so it is already on in every timezone at launch). */
export function isXmasWindow(now: Date): boolean {
  const month = now.getMonth();
  const day = now.getDate();
  return (month === 11 && day >= 13) || (month === 0 && day <= 7);
}

/**
 * `?xmas=on` / `?xmas=off` previews outside (or hides inside) the window; the
 * choice is kept in sessionStorage so it survives client navigation.
 */
export function resolveXmasOverride(search: string, storage: Storage | null): XmasOverride {
  const param = new URLSearchParams(search).get('xmas');
  try {
    if (param === 'on' || param === 'off') {
      storage?.setItem(XMAS_STORAGE_KEY, param);
      return param;
    }
    const stored = storage?.getItem(XMAS_STORAGE_KEY);
    return stored === 'on' || stored === 'off' ? stored : null;
  } catch {
    // Storage can throw (Safari private mode, blocked cookies): the URL still wins.
    return param === 'on' || param === 'off' ? param : null;
  }
}

/**
 * Snow is opt-in: inside the window it falls only once the user has turned it
 * on with the ❄️ toggle. The `?xmas=` override wins over both date and toggle.
 */
export function shouldShowSnow({ now, override, enabled }: { now: Date; override: XmasOverride; enabled: boolean }): boolean {
  if (override) return override === 'on';
  return isXmasWindow(now) && enabled;
}

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSnowPref(storage: Storage | null = localStore()): boolean {
  try {
    return storage?.getItem(SNOW_PREF_KEY) === 'on';
  } catch {
    return false;
  }
}

/** Saves the choice and tells every mounted snowfall/toggle in this tab right away. */
export function writeSnowPref(on: boolean, storage: Storage | null = localStore()): void {
  try {
    if (on) storage?.setItem(SNOW_PREF_KEY, 'on');
    else storage?.removeItem(SNOW_PREF_KEY);
  } catch {
    // Storage blocked: the toggle still works until reload.
  }
  window.dispatchEvent(new CustomEvent(SNOW_PREF_EVENT, { detail: on }));
}

/** Re-reads the toggle whenever it changes here or in another tab. Returns the unsubscribe. */
export function subscribeSnowPref(cb: (on: boolean) => void): () => void {
  const onPref = (e: Event) => cb((e as CustomEvent<boolean>).detail);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SNOW_PREF_KEY || e.key === null) cb(readSnowPref());
  };
  window.addEventListener(SNOW_PREF_EVENT, onPref);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SNOW_PREF_EVENT, onPref);
    window.removeEventListener('storage', onStorage);
  };
}

/** Static holiday decorations (logo hat): the date window or the `?xmas=` override; no motion gate. */
export function shouldShowXmasDecor({ now, override }: { now: Date; override: XmasOverride }): boolean {
  if (override) return override === 'on';
  return isXmasWindow(now);
}

export type BurstPoint = { x: number; y: number };

function centerOf(el: Element): BurstPoint {
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Fires the snow burst from the element's center; a no-op when the snowfall isn't mounted. */
export function burstFromElement(el: Element): void {
  window.dispatchEvent(new CustomEvent(XMAS_BURST_EVENT, { detail: centerOf(el) }));
}

// A burst asked for before the lazy snowfall canvas has loaded (the toggle's
// first tap); the canvas plays it on mount.
let pendingBurst: BurstPoint | null = null;

export function queueBurstFromElement(el: Element): void {
  pendingBurst = centerOf(el);
}

export function takePendingBurst(): BurstPoint | null {
  const p = pendingBurst;
  pendingBurst = null;
  return p;
}
