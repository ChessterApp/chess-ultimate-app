/**
 * Where every in-app screen sits in the navigation tree — the shared header
 * (AppHeader) reads this to pick the back target and the compact title.
 */

/** The five tab roots: no back button, the avatar sits in the header. */
export const TAB_ROOTS = ['/dashboard', '/play', '/games', '/coach', '/learn'] as const;

/**
 * Screens that own the full desktop canvas (board/chat layouts sized to the
 * viewport). From `md` up they are sidebar destinations and get no header bar.
 */
const WORKSPACE_ROUTES = [
  '/play', '/coach', '/analyze', '/database', '/editor', '/game', '/position',
  '/review', '/opponent', '/puzzle',
];

/** Full-bleed dark game screens: the header bar matches them. */
const DARK_ROUTES = ['/games/tug-of-war'];

/** Top-level screens outside the tab set, and the tab/screen that leads to them. */
const PARENTS: Record<string, string> = {
  '/puzzle': '/games',
  '/database': '/learn',
  '/settings': '/profile',
  '/delete-account': '/settings',
  '/avatar': '/profile',
  '/shop': '/profile',
  '/legion': '/profile',
  '/cup': '/profile',
  '/coins': '/shop',
  '/cards': '/profile',
};

/** Detail screens whose path parent is not a page of its own. */
const DETAIL_PARENTS: [prefix: string, parent: string][] = [
  ['/play/live', '/play'],
  ['/review', '/database'],
  ['/family/join', '/dashboard'],
  ['/g', '/dashboard'],
];

/**
 * Compact-bar titles (full message keys), exact paths. Detail screens (a
 * course, a lesson, a tournament) use the text of their own h1.
 */
const TITLES: Record<string, string> = Object.fromEntries([
  ['/dashboard/analysis', 'navigation.analysis'],
  ['/dashboard', 'navigation.home'],
  ['/play', 'tab.play'],
  ['/games/puzzlerush', 'puzzleRush.title'],
  ['/games/tug-of-war', 'tugOfWar.title'],
  ['/games/wheel', 'wheel.title'],
  ['/games', 'gamesHub.title'],
  ['/coach', 'navigation.coach'],
  ['/learn', 'navigation.learn'],
  ['/puzzle', 'navigation.puzzles'],
  ['/database', 'navigation.database'],
  ['/editor', 'navigation.editor'],
  ['/analyze', 'navigation.analyze'],
  ['/opponent', 'navigation.opponent'],
  ['/review', 'navigation.gameReview'],
  ['/settings', 'settingsPage.title'],
  ['/profile', 'navigation.profile'],
  ['/leaderboard', 'leaderboard.title'],
  ['/shop', 'gamification.shop.title'],
  ['/avatar', 'gamification.shop.customize'],
  ['/legion', 'gamification.legion.title'],
  ['/cup', 'gamification.cup.title'],
  ['/coins', 'gamification.coins'],
  ['/cards', 'patternCards.title'],
  ['/tournaments', 'ceTournaments.title'],
]);

function within(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function isTabRoot(pathname: string): boolean {
  return (TAB_ROOTS as readonly string[]).includes(pathname);
}

export function isWorkspaceRoute(pathname: string): boolean {
  return WORKSPACE_ROUTES.some((route) => within(pathname, route));
}

export function isDarkRoute(pathname: string): boolean {
  return DARK_ROUTES.includes(pathname);
}

/** The screen one level up, or null on a tab root. */
export function parentRoute(pathname: string): string | null {
  if (isTabRoot(pathname)) return null;
  if (PARENTS[pathname]) return PARENTS[pathname];
  const detail = DETAIL_PARENTS.find(([prefix]) => pathname.startsWith(`${prefix}/`));
  if (detail) return detail[1];
  const segments = pathname.split('/').filter(Boolean);
  return segments.length > 1 ? `/${segments.slice(0, -1).join('/')}` : '/dashboard';
}

export function screenTitleKey(pathname: string): string | null {
  return TITLES[pathname] ?? null;
}
