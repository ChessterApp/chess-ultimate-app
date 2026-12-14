/**
 * Holiday snowfall: when it shows, and the logo burst signal.
 * The canvas itself is lazy-loaded (components/xmas/Snowfall) so none of the
 * drawing code ships in the shared bundle.
 */

/**
 * Board/game screens stay snow-free. Whole-segment match ('/game' covers
 * /game/123, not /games); a trailing '/' means sub-routes only ('/games/'
 * leaves the /games lobby snowy but not /games/tug-of-war).
 * '/puzzle' and '/analyze' are the live routes behind '/puzzles' and '/analysis'.
 */
export const XMAS_EXCLUDED_ROUTES = [
  '/play',
  '/game',
  '/puzzles',
  '/puzzle',
  '/games/',
  '/analysis',
  '/analyze',
  '/position',
] as const;

export const XMAS_STORAGE_KEY = 'chesster:xmas';
export const XMAS_BURST_EVENT = 'chesster:xmas-burst';

export type XmasOverride = 'on' | 'off' | null;

/** Dec 13 00:00 through Jan 7 23:59, in the user's local time (Dec 13 so it is already on in every timezone at launch). */
export function isXmasWindow(now: Date): boolean {
  const month = now.getMonth();
  const day = now.getDate();
  return (month === 11 && day >= 13) || (month === 0 && day <= 7);
}

export function isXmasExcludedRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return XMAS_EXCLUDED_ROUTES.some((route) =>
    route.endsWith('/') ? pathname.startsWith(route) : pathname === route || pathname.startsWith(`${route}/`),
  );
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

/** Route and reduced-motion always win; the override only replaces the date check. */
export function shouldShowSnow({
  now,
  pathname,
  override,
  reducedMotion,
}: {
  now: Date;
  pathname: string | null | undefined;
  override: XmasOverride;
  reducedMotion: boolean;
}): boolean {
  if (reducedMotion || isXmasExcludedRoute(pathname)) return false;
  if (override) return override === 'on';
  return isXmasWindow(now);
}

/** Static holiday decorations (logo hat): the date window or the `?xmas=` override; no route or motion gate. */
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
