/**
 * The voice pipeline (prototype, 2026-10-25): speech → transcript → the TEXT coach → speech.
 *
 * Alexander's proposal: one brain for everything. The student's words go through Google's
 * transcription-only Live model, the text goes to the ordinary text turn (`/api/coach/chat`, with
 * every server-side mechanism: pre-steps, the board, the answer check that withholds wrong
 * sentences), and the streamed answer is read aloud sentence by sentence by Google's TTS. No second
 * model talks to the student, so nothing is said that the server did not verify, and the board is
 * moved by the server, never by a model's tool call. Pure helpers here; the hook is
 * src/hooks/usePipelineVoice.ts.
 */

import { stripNotes } from './voice-notes';

// The model's own final transcript is what sends an utterance (usually 0.3–0.5 s after speech ends); an
// interim transcript stands in only when no final comes: unchanged this long with a terminal mark…
export const STT_STABLE_MS = 900;       // (700/1000/300 were tried 25.10: the interim text went out garbled before the final)
export const STT_STABLE_SLOW_MS = 1300;  // …or this long without one (the stand, 25.10: «Коня в три.» went at 350 ms, «конь f3» came after)
export const SILENCE_MS = 400;         // no speech energy for this long before an utterance may close

/**
 * The text a sentence is read from: markdown and board markup stripped, whitespace collapsed — and no system
 * record in it: a note tag in square brackets («[Board] …»), a position record (FEN), a tool's name are never read
 * aloud in either voice mode (src/lib/coach/voice-notes.ts, 11.11).
 */
export function speakable(text: string): string {
  const plain = text
    .replace(/\[\[[^\]]*\]\]/g, ' ')                  // [[arrows: …]] left by the stream
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')            // images
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/g, '$1')  // [text](url) → text
    .replace(/https?:\/\/\S+/g, ' ');
  const out = stripNotes(plain)
    .replace(/`+/g, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|\n)\s{0,3}(?:[-*•]|\d+[.)])\s+/g, '$1')  // list bullets
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')         // headings
    .replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=[\s.,!?;:]|$)/g, '$1$2')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
  return /[\p{L}\p{N}]/u.test(out) ? out : '';  // a sentence that was nothing but a record leaves only its dots
}

const SENTENCE_END = /[.!?…]+(?:["»)]+)?(?=\s|$)/g;
const MIN_SENTENCE_CHARS = 2;

/**
 * The complete sentences at the head of *buffer* and what is left. An abbreviation-like dot inside
 * a move («1.e4», «Кf3.») is not a boundary: a boundary needs whitespace or the end after it.
 */
export function takeSentences(buffer: string, final = false): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = buffer;
  for (;;) {
    SENTENCE_END.lastIndex = 0;
    const m = SENTENCE_END.exec(rest);
    if (!m) break;
    const cut = m.index + m[0].length;
    const head = rest.slice(0, cut).trim();
    rest = rest.slice(cut);
    if (head.length >= MIN_SENTENCE_CHARS) sentences.push(head);
  }
  if (final && rest.trim().length >= MIN_SENTENCE_CHARS) {
    sentences.push(rest.trim());
    rest = '';
  }
  return { sentences, rest };
}

/** Sentences shorter than this are read together with the next one: fewer TTS calls, the same flow. */
export const MIN_CHUNK_CHARS = 60;

/**
 * Sentences grouped into chunks of at least MIN_CHUNK_CHARS for one TTS call each; a short tail waits
 * for the next sentence unless *final*. Returns the chunks and the sentences still waiting.
 */
export function groupChunks(sentences: string[], final = false, minChars = MIN_CHUNK_CHARS): { chunks: string[]; waiting: string[] } {
  const chunks: string[] = [];
  let current: string[] = [];
  let length = 0;
  for (const s of sentences) {
    current.push(s);
    length += s.length;
    if (length >= minChars) {
      chunks.push(current.join(' '));
      current = [];
      length = 0;
    }
  }
  if (final && current.length) {
    chunks.push(current.join(' '));
    current = [];
  }
  return { chunks, waiting: current };
}

/** A chunk longer than this is read in parts split at commas, dashes or colons: one long call took 8.6 s. */
export const MAX_CHUNK_CHARS = 150;
/** The first chunk of an answer is shorter still: OpenRouter answers a chunk whole, so its length is the wait. */
export const FIRST_CHUNK_MAX_CHARS = 90;
/** Chunks fetched ahead at once while the earlier ones play. */
export const TTS_IN_FLIGHT = 2;

export function splitLong(chunk: string, maxChars = MAX_CHUNK_CHARS): string[] {
  const out: string[] = [];
  let rest = chunk.trim();
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '), window.lastIndexOf(' — '), window.lastIndexOf(' – '));
    if (cut < maxChars / 3) cut = window.lastIndexOf(' ');
    if (cut <= 0) break;
    const sep = rest[cut] === ' ' ? 1 : (rest.slice(cut, cut + 3) === ' — ' || rest.slice(cut, cut + 3) === ' – ' ? 3 : 2);
    out.push(rest.slice(0, cut + (sep === 1 ? 0 : 1)).trim());
    rest = rest.slice(cut + sep).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Whether the transcript heard so far is the student's whole utterance: speech energy stopped
 * SILENCE_MS ago, and the text has not changed for STT_STABLE_MS (with a terminal mark) or
 * STT_STABLE_SLOW_MS (without one). All times in ms on one clock.
 */
export function utteranceReady(
  transcript: string,
  now: number,
  lastChangeAt: number,
  lastSpeechAt: number | null,
): boolean {
  const text = transcript.trim();
  if (!text) return false;
  if (lastSpeechAt !== null && now - lastSpeechAt < SILENCE_MS) return false;
  const stable = now - lastChangeAt;
  if (/[.!?…]["»)]*$/.test(text)) return stable >= STT_STABLE_MS;
  return stable >= STT_STABLE_SLOW_MS;
}

/**
 * The words of the current utterance when the transcription model keeps a running transcript: what
 * came after *baseline* (the text already sent), else the whole text.
 */
export function newWords(transcript: string, baseline: string): string {
  const t = transcript.trim();
  const b = baseline.trim();
  if (b && t.startsWith(b)) return t.slice(b.length).trim();
  return t;
}

/** The final transcript extends words already sent from the interim one within this long: the turn is sent again whole. */
export const INTERIM_REPLACE_MS = 2500;

const normWords = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * Whether the model's final transcript is the same utterance as the interim text sent a moment ago, only
 * longer or punctuated differently («Давай сыграем.» → «Давай сыграем, я белыми.»): then the partial turn
 * is replaced by the whole one instead of a second turn («я белыми.») following it (the stand, 25.10).
 */
export function extendsSentText(finalText: string, sentText: string): boolean {
  const f = normWords(finalText);
  const s = normWords(sentText);
  if (!f || !s || f === s) return false;
  return f.startsWith(s + ' ') || f.startsWith(s);
}

/**
 * Whether the final transcript is the interim text already sent, only re-cased or re-punctuated («разминка. дай
 * мне…» → «Разминка. Дай мне…»): then nothing goes again — the turn that began is the turn (the stand, 17.11:
 * the phrase stood in the chat twice and its first answer was cut).
 */
export function sameSentText(finalText: string, sentText: string): boolean {
  const f = normWords(finalText);
  return f !== '' && f === normWords(sentText);
}

export type PipelineLocale = 'ru' | 'kk' | 'en';

/** The language of the student's words, for the filler and the TTS voice: Kazakh letters, Latin, else Russian. */
export function localeOf(text: string, fallback: PipelineLocale = 'ru'): PipelineLocale {
  const t = text || '';
  if (/[әғқңөұүһі]/i.test(t)) return 'kk';
  const latin = (t.match(/[a-z]/gi) || []).length;
  const cyr = (t.match(/[а-яё]/gi) || []).length;
  if (latin >= 3 && latin >= cyr * 2) return 'en';  // a word, not a bare move like «e4»
  if (cyr > 0) return 'ru';
  return fallback;
}

/**
 * The language a turn is spoken in before the coach's own words show one (the move read out from the server's
 * view comes first). The student's words name it; a bare move («е два е четыре», «e4») names none and keeps the
 * language of the talk so far (*previous*), else the interface's. 17.11: in a Kazakh game on a Russian
 * interface the coach's move was read in Russian.
 */
export function turnLocale(text: string, ui: PipelineLocale, previous: PipelineLocale | null): PipelineLocale {
  if (looksLikeMove(text)) return previous ?? localeOf(text, ui);
  return localeOf(text, ui);
}

// ── the spoken filler («Сейчас посмотрю.») ──────────────────────────────────
// A canned clip in the coach's voice that fills the wait for the text coach's answer. Until 30.11 one of three
// played at once after every request that was not a move — «Секунду, гляну на доску» after each one of a long game
// got on the nerves of the people who tested the audio mode with their students (voice message, 30.11). Now:
//   · it plays only when nothing has sounded FILLER_AFTER_MS after the student's words — a quick answer needs none;
//   · when the answer's text is already there and only its sound is on the way, a short one («Так…») — the wait
//     is nearly over, and a whole phrase would hold the answer back;
//   · in a game it is a short one too («Так…», «Хм…»), and at most one in GAME_FILLER_EVERY of the turns that waited;
//   · the clips are a pool, and none of the last FILLER_KEEP is said again.
// The clips of 18.11 (ru-1…3, kk-1…2, en-1…2) keep their names: older builds of the app ask for them.

export interface FillerPool {
  /** A question, a request outside a game: «Сейчас посмотрю.», «Дай подумать.» */
  long: string[];
  /** In a game: «Так…», «Хм…» */
  short: string[];
}

const clips = (locale: string, names: Array<number | string>) => names.map((n) => `/voice/fillers/${locale}-${n}.pcm`);

export const FILLERS: Record<PipelineLocale, FillerPool> = {
  // (ru-2 «Секунду, гляну на доску.» is left out: the phrase the message was about)
  ru: { long: clips('ru', [1, 3, 4, 5, 6, 7, 8, 9]), short: clips('ru', ['s1', 's2', 's3', 's4', 's5']) },
  kk: { long: clips('kk', [1, 2, 3, 4, 5, 6, 7, 8]), short: clips('kk', ['s1', 's2', 's3', 's4', 's5']) },
  en: { long: clips('en', [1, 2, 3, 4, 5, 6, 7, 8]), short: clips('en', ['s1', 's2', 's3', 's4', 's5']) },
};

/** Nothing has sounded this long after the student's words: the filler plays. */
export const FILLER_AFTER_MS = 2000;
/** The last clips said are not said again. */
export const FILLER_KEEP = 3;
/** In a game: one filler at most in this many turns that waited long enough for one. */
export const GAME_FILLER_EVERY = 3;

/** What the fillers of this voice session have been: the clips said last, and the waits of a game passed in silence. */
export interface FillerMemory {
  recent: string[];
  silentInGame: number;
}

export function newFillerMemory(): FillerMemory {
  return { recent: [], silentInGame: GAME_FILLER_EVERY };  // the first wait of a game gets its «Так…»
}

/** What the wait is like when its filler is due. */
export interface FillerWait {
  /** A game against the coach is on the screen. */
  inGame: boolean;
  /** The answer's text has come and its sound is being made: the wait is nearly over. */
  soon: boolean;
}

/**
 * The clip for a wait that has lasted FILLER_AFTER_MS, or null — silence (a game's turn between two fillers).
 * `memory` is updated: the clip is remembered, a game's silent wait counted.
 */
export function nextFiller(locale: PipelineLocale, wait: FillerWait, memory: FillerMemory, pick: number = Math.random()): string | null {
  const pool = FILLERS[locale] ?? FILLERS.ru;
  if (wait.inGame) {
    if (memory.silentInGame < GAME_FILLER_EVERY - 1) {
      memory.silentInGame += 1;
      return null;
    }
    memory.silentInGame = 0;
  }
  const list = wait.inGame || wait.soon ? pool.short : pool.long;
  const fresh = list.filter((path) => !memory.recent.includes(path));
  const from = fresh.length ? fresh : list;
  const path = from[Math.min(from.length - 1, Math.floor(pick * from.length))];
  memory.recent = [...memory.recent, path].slice(-FILLER_KEEP);
  return path;
}

// ── the transcription connection's lifetime (25.10) ─────────────────────────
// A Live connection lives about ten minutes. Rather than letting it drop mid-sentence, a fresh one is
// opened and takes over in a quiet moment after STT_ROTATE_MS, or as soon as the server says goAway;
// no later than STT_ROTATE_HARD_MS even while the student talks (the words heard so far go first).
export const STT_ROTATE_MS = 7 * 60 * 1000;
export const STT_ROTATE_HARD_MS = 9 * 60 * 1000;
export const STT_QUIET_MS = 1500;
export const STT_ROTATE_RETRY_MS = 30 * 1000;
/** After an unexpected drop: a new connection, these pauses before each try; then the microphone stops with a message. */
export const STT_RECONNECT_DELAYS_MS = [300, 1000, 2500];

export function rotationDue(
  now: number,
  openedAt: number,
  lastSpeechAt: number | null,
  unsent: boolean,
  goAway = false,
): 'soft' | 'hard' | null {
  const age = now - openedAt;
  if (age >= STT_ROTATE_HARD_MS) return 'hard';
  const quiet = (lastSpeechAt === null || now - lastSpeechAt >= STT_QUIET_MS) && !unsent;
  if ((age >= STT_ROTATE_MS || goAway) && quiet) return 'soft';
  return null;
}

// ── a TTS call that failed ────────────────────────────────────────────────────
/** The minute's quota (429) is waited out, up to this long per chunk, so no sentence is dropped from the reading. */
export const TTS_WAIT_MAX_MS = 45_000;

/** Once a chunk was left unread for the quota, the next chunks get one try each this long, no waiting: the day's
 *  quota (the stand, 25.10: 429 for 20 minutes straight) cannot be waited out, and the student reads the text. */
export const TTS_BLOCK_MS = 60_000;

/** How long to wait before trying the chunk again, or null to leave it unread (the text is on the screen). */
export function ttsRetryDelay(status: number, attempt: number, waitedMs: number): number | null {
  if (waitedMs >= TTS_WAIT_MAX_MS) return null;
  if (status === 429) return Math.min(8000, 1000 * 2 ** attempt);  // 1, 2, 4, 8, 8… seconds
  if (status >= 500) return attempt < 3 ? 1000 : null;             // a blip: a second, three times
  return null;
}

// ── a move, said by the system before the model speaks (25.10) ───────────────
// In a game the server plays the student's move and gets the engine's reply before the model says a word
// (src/server._game_prestep); the `game` board action carries both. The pipeline reads them out at once —
// «е четыре. Отвечаю е пять.» — and the model's comment follows (the server tells it not to restate them).
const RU_FILES: Record<string, string> = { a: 'а', b: 'бэ', c: 'цэ', d: 'дэ', e: 'е', f: 'эф', g: 'же', h: 'аш' };
const RU_RANKS = ['один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь'];
const KK_RANKS = ['бір', 'екі', 'үш', 'төрт', 'бес', 'алты', 'жеті', 'сегіз'];
const PIECES: Record<PipelineLocale, Record<string, string>> = {
  ru: { K: 'король', Q: 'ферзь', R: 'ладья', B: 'слон', N: 'конь', P: 'пешка' },
  kk: { K: 'король', Q: 'ферзь', R: 'тура', B: 'піл', N: 'ат', P: 'пешка' },
  en: { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' },
};
const WORDS: Record<PipelineLocale, { takes: string; check: string; mate: string; short: string; long: string; promotes: string }> = {
  ru: { takes: 'бьёт', check: 'шах', mate: 'мат', short: 'короткая рокировка', long: 'длинная рокировка', promotes: 'превращается в' },
  kk: { takes: 'алады', check: 'шах', mate: 'мат', short: 'қысқа рокировка', long: 'ұзын рокировка', promotes: 'айналады' },
  en: { takes: 'takes', check: 'check', mate: 'mate', short: 'short castle', long: 'long castle', promotes: 'promotes to' },
};

function spokenSquare(sq: string, locale: PipelineLocale): string {
  if (locale === 'en') return sq;
  const rank = Number(sq[1]) - 1;
  return `${RU_FILES[sq[0]] ?? sq[0]} ${(locale === 'kk' ? KK_RANKS : RU_RANKS)[rank] ?? sq[1]}`;
}

/** A move in SAN as a listener follows it: «конь эф три», «е бьёт дэ пять, шах», «короткая рокировка». */
export function spokenMove(san: string, locale: PipelineLocale = 'ru'): string {
  const w = WORDS[locale];
  const p = PIECES[locale];
  const mark = san.includes('#') ? `, ${w.mate}` : san.includes('+') ? `, ${w.check}` : '';
  const core = san.replace(/[+#!?]+$/g, '');
  if (/^O-O-O/.test(core)) return `${w.long}${mark}`;
  if (/^O-O/.test(core)) return `${w.short}${mark}`;
  const m = /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?$/.exec(core);
  if (!m) return san;
  const [, piece, fromFile, , capture, to, promo] = m;
  const target = spokenSquare(to, locale);
  let out: string;
  if (!piece) {
    out = capture && fromFile ? `${locale === 'en' ? fromFile : RU_FILES[fromFile]} ${w.takes} ${target}` : target;
    if (promo) out += ` ${w.promotes} ${p[promo]}`;
  } else {
    out = `${p[piece]} ${capture ? `${w.takes} ` : ''}${target}`;
  }
  return `${out}${mark}`;
}

/**
 * What the system says the moment a game view arrives: the student's move and the engine's reply; the reply alone
 * when there is no student move (a game started as Black, «продолжить отсюда» with the engine to move — audit
 * 26.10) or when `replyOnly` (a move made by hand: the student saw their own move). Null when there is nothing.
 */
export function movePhrase(
  view: { student?: { san: string } | null; engine?: { san: string } | null; status?: string; ply?: number },
  locale: PipelineLocale = 'ru',
  replyOnly = false,
): string | null {
  const student = replyOnly ? undefined : view.student?.san;
  const engine = view.engine?.san;
  if (!student && !engine) return null;
  const over = view.status === 'finished';
  const opening = !view.student && view.ply === 1;  // a game started as Black: the engine's first move
  const reply = opening
    ? (locale === 'kk' ? 'Бастаймын:' : locale === 'en' ? 'I open with' : 'Мой первый ход:')
    : (locale === 'kk' ? 'Жауабым:' : locale === 'en' ? 'I reply' : 'Отвечаю');
  const end = locale === 'kk' ? ' Партия аяқталды.' : locale === 'en' ? ' The game is over.' : ' Партия окончена.';
  const parts = [student ? `${spokenMove(student, locale)}.` : '', engine ? `${reply} ${spokenMove(engine, locale)}.` : ''].filter(Boolean);
  return `${parts.join(' ')}${over ? end : ''}`;
}

const MOVE_LEAD = /^(?:(?:ну|так|хорошо|ладно|давай|тогда|я|пойду|хожу|сыграю|играю|ход|ставлю|мой|пожалуй|наверное|может|ok|okay|i|play|go|move)[\s,]+)+/i;
const MOVE_WORDS = /^(?:[a-h]\s*[1-8]|[а-яё]{1,3}\s*(?:[1-8]|один|два|три|четыре|пять|шесть|семь|восемь)|(?:короткая|длинная|short|long|kingside|queenside)\s+(?:рокир|castl)|(?:кон[ьяюеиё][а-яё]{0,2}|слон[а-яё]*|ладь[а-яё]*|ферз[а-яё]*|корол[а-яё]*|пешк[а-яё]*|knight|bishop|rook|queen|king|pawn|рокир[а-яё]*|castl[a-z]*)(?![а-яёa-z]))/i;  // \w and \b are ASCII-only in JS

/** The words are probably a move («е четыре», «конь эф три», «ну, слон цэ четыре»): no filler, the move's own phrase comes within a second. */
export function looksLikeMove(text: string): boolean {
  const t = (text || '').trim().replace(/^[\s,.!—–-]+/, '').replace(/[.!?…]+$/, '');
  if (!t || t.split(/\s+/).length > 6) return false;
  // «на два хода назад», «верни ход»: a game command, not a move — the filler plays (audit 26.10)
  if (/(?:^|[^а-яёa-z])(?:назад|верн|отмен|ход(?:а|ов)?(?:[^а-яёa-z]|$)|back|undo)/i.test(t)) return false;
  return MOVE_WORDS.test(t.replace(MOVE_LEAD, ''));
}
