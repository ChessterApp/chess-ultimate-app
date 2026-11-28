/**
 * Lazy engine warm-ups for always-mounted UI (shell, sidebar, bottom nav).
 * Importing the engine singletons statically would pull Stockfish/Maia code,
 * chess.js and the Maia move tables into every route's shared bundle.
 */

export function warmMaiaLazy(): void {
  void import('./maiaSingleton').then((m) => m.warmMaia()).catch(() => {})
}

export function prewarmEngines(): void {
  void import('./stockfishSingleton').then((m) => m.warmStockfish()).catch(() => {})
  void import('./maiaSingleton').then((m) => m.prewarmMaiaDownload()).catch(() => {})
}
