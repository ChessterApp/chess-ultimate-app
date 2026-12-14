/**
 * Holiday snowfall: when it shows, and the logo burst signal.
 * The canvas itself is lazy-loaded (components/xmas/Snowfall) so none of the
 * drawing code ships in the shared bundle.
 */

export const XMAS_STORAGE_KEY = 'chesster:xmas';
export const XMAS_BURST_EVENT = 'chesster:xmas-burst';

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

/** Every page gets snow; reduced motion always wins, the override only replaces the date check. */
export function shouldShowSnow({
  now,
  override,
  reducedMotion,
}: {
  now: Date;
  override: XmasOverride;
  reducedMotion: boolean;
}): boolean {
  if (reducedMotion) return false;
  if (override) return override === 'on';
  return isXmasWindow(now);
}

/** Static holiday decorations (logo hat): the date window or the `?xmas=` override; no motion gate. */
export function shouldShowXmasDecor({ now, override }: { now: Date; override: XmasOverride }): boolean {
  if (override) return override === 'on';
  return isXmasWindow(now);
}

/** Fires the snow burst from the element's center; a no-op when the snowfall isn't mounted. */
export function burstFromElement(el: Element): void {
  const rect = el.getBoundingClientRect();
  window.dispatchEvent(
    new CustomEvent(XMAS_BURST_EVENT, {
      detail: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    }),
  );
}
