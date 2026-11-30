// Define the structure of your ECO data
interface EcoEntry {
  name: string;
  moves: string;
  eco?: string;
}

// Type for the entire ECO database
type EcoDatabase = Record<string, EcoEntry>;

/**
 * Check if a given FEN exists in the ECO database
 * @param fen - The FEN string to check
 * @param ecoDatabase - The ECO database object (defaults to imported data)
 * @returns The ECO entry if found, null if not found
 */
export function checkFenInEco(fen: string, ecoDatabase: EcoDatabase): EcoEntry | null {
  return ecoDatabase[fen] || null;
}

/**
 * Check if a FEN exists and return boolean
 * @param fen - The FEN string to check
 * @param ecoDatabase - The ECO database object (defaults to imported data)
 * @returns true if FEN exists, false otherwise
 */
export function fenExists(fen: string, ecoDatabase: EcoDatabase): boolean {
  return fen in ecoDatabase;
}

// Runtime-fetched ECO database cache (JSON files served from /data/eco/).
// One load per session: concurrent callers share the same in-flight promise
// (a move list resolves every position at once); a failed load is retried.
let _ecoLoad: Promise<EcoDatabase[]> | null = null;

const ECO_FILES = ['ecoA', 'ecoB', 'ecoC', 'ecoD', 'ecoE', 'eco_interpolated'] as const;

function loadAllDatabases(): Promise<EcoDatabase[]> {
  if (!_ecoLoad) {
    _ecoLoad = Promise.all(
      ECO_FILES.map(name =>
        fetch(`/data/eco/${name}.json`).then(r => {
          if (!r.ok) throw new Error(`ECO ${name}: ${r.status}`);
          return r.json() as Promise<EcoDatabase>;
        })
      )
    ).catch(err => {
      _ecoLoad = null;
      throw err;
    });
  }
  return _ecoLoad;
}

/** Start the ECO download ahead of need (nav warm-up / idle). Never throws. */
export function preloadEcoDatabases(): void {
  loadAllDatabases().catch(() => {});
}

/** Test helper. */
export function __resetEcoCacheForTests(): void {
  _ecoLoad = null;
  _ecoByPosition = null;
}

export async function isFenInAllDatabases(fen: string): Promise<boolean> {
  const databases = await loadAllDatabases();
  return databases.some(db => fenExists(fen, db));
}

// Position key without the move clocks, so transpositions match.
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

let _ecoByPosition: Map<string, EcoEntry> | null = null;

/** ECO code + name of the named opening at this exact position, if any. */
export async function findEcoOpening(fen: string): Promise<{ eco: string | null; name: string } | null> {
  const databases = await loadAllDatabases();
  if (!_ecoByPosition) {
    const index = new Map<string, EcoEntry>();
    for (const db of databases) {
      for (const [key, entry] of Object.entries(db)) {
        if (!index.has(positionKey(key))) index.set(positionKey(key), entry);
      }
    }
    _ecoByPosition = index;
  }
  const entry = _ecoByPosition.get(positionKey(fen));
  return entry ? { eco: entry.eco ?? null, name: entry.name } : null;
}
