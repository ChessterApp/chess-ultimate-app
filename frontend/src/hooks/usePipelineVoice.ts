/**
 * usePipelineVoice — the voice pipeline prototype (2026-10-25): the student's speech is transcribed
 * by Google's transcription-only Live model, the words go to the TEXT coach as an ordinary chat turn
 * (the page's sendMessage: every server mechanism, the board moved by the server, wrong sentences
 * withheld before they are shown), and the streamed answer is read aloud sentence by sentence by
 * Google's TTS (/api/coach/voice/tts). A canned filler («Сейчас посмотрю») plays at once so the
 * student hears something within a second while the coach thinks.
 *
 * Same shape as useGeminiLive for the composer (status, isActive, prepare, connect, disconnect), so
 * CoachChat switches between the two by `?voice=pipeline` (readVoiceMode).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import type { LiveStatus } from './useGeminiLive';
import {
  FIRST_CHUNK_MAX_CHARS, INTERIM_REPLACE_MS, STT_RECONNECT_DELAYS_MS, STT_ROTATE_RETRY_MS, TTS_BLOCK_MS, TTS_IN_FLIGHT, extendsSentText, sameSentText, FILLER_AFTER_MS, newFillerMemory, nextFiller,
  groupChunks, localeOf, looksLikeMove, movePhrase, newWords, rotationDue, speakable, splitLong, takeSentences, ttsRetryDelay, turnLocale, utteranceReady,
  type PipelineLocale,
} from '@/lib/coach/voice-pipeline';
import { gameFromActions } from '@/lib/coach/voice-game';
import { UtteranceCutter, wavBytes } from '@/lib/coach/voice-utterance';
import { PROVIDER as STREAM_PROVIDER, StreamEar, type StreamSocket, type StreamTicket } from '@/lib/coach/voice-stream-stt';
import { directPost, warmDirect } from '@/lib/coach/direct-client';
import { getMicrophone } from '@/lib/audio-session';

export type VoiceMode = 'live' | 'pipeline';

/** The mode someone chose: `?voice=pipeline|live` in the address, else localStorage `coachVoiceMode`, else the
 *  build's NEXT_PUBLIC_COACH_VOICE_MODE. Null when nobody chose — then the coach server says (below).
 *
 *  08.12: Gemini Live is chosen only for the page whose address names it. It speaks to the student by itself —
 *  nothing it says passes the coach's answer check — so it is not remembered: a browser that once opened
 *  `?voice=live` stayed in Live on every later visit, whatever the server said. `pipeline` is remembered as before,
 *  and a `live` stored by an older page is dropped. */
export function chosenVoiceMode(): VoiceMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search).get('voice');
    if (q === 'live') {
      try { window.localStorage.removeItem('coachVoiceMode'); } catch { /* storage may be blocked */ }
      return q;
    }
    if (q === 'pipeline') {
      try { window.localStorage.setItem('coachVoiceMode', q); } catch { /* storage may be blocked */ }
      return q;
    }
    const stored = window.localStorage.getItem('coachVoiceMode');
    if (stored === 'pipeline') return stored;
    if (stored === 'live') window.localStorage.removeItem('coachVoiceMode');
  } catch {
    /* storage may be blocked */
  }
  const built = process.env.NEXT_PUBLIC_COACH_VOICE_MODE;
  return built === 'pipeline' || built === 'live' ? built : null;
}

/** The mode the page starts in: the chosen one, else the pipeline — the coach's checked answer read aloud. Before
 *  08.12 it was Gemini Live until the server had answered: a server that answered late, or not at all, left the
 *  student in Live. Live now starts only when the address, the build or the coach server names it. */
export function readVoiceMode(): VoiceMode {
  return chosenVoiceMode() ?? 'pipeline';
}

/** The coach server's default mode (Hermes GET /api/coach/voice/mode, COACH_VOICE_MODE in its .env): the server
 *  that holds the coach's model and voice turns the pipeline on, and off again, without a site release. Null —
 *  an older server, no answer in time, a failure: the page stays as it is. */
export async function fetchServerVoiceMode(): Promise<VoiceMode | null> {
  return (await fetchServerVoice())?.mode ?? null;
}

/** Who turns the student's words into text in the pipeline: the coach server (each utterance goes to
 *  POST /api/coach/voice/stt — Hermes src/voice_stt.py, OpenRouter) or Google (the microphone streamed to its
 *  transcription model with a token of the site, as before 18.11). */
export type SttTransport = 'server' | 'google';

/** Base64 of 16-bit little-endian PCM (the coach server's speech_audio frames) as samples. */
export function base64Pcm(b64: string): Int16Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length - (bin.length % 2));
  for (let i = 0; i < bytes.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/**
 * What the voice is doing, for the student to see (tester, 19.11): listening — the mic is open, nobody speaks; hearing —
 * the student is speaking; recognizing — the words are being turned into text; thinking — they went to the coach, no
 * voice yet; speaking — the coach talks. The app's pipeline-voice.ts has the same.
 */
export type VoiceStage = 'idle' | 'connecting' | 'listening' | 'hearing' | 'recognizing' | 'thinking' | 'speaking' | 'error';
/** The meter: how often it moves, and the level that fills it. */
export const LEVEL_EVERY_MS = 100;
export const LEVEL_FULL_RMS = 0.12;

/** The coach server's voice settings: the default mode and who hears. Null — an older server, no answer, a failure. */
export async function fetchServerVoice(): Promise<{ mode: VoiceMode | null; stt: SttTransport; tokenTurns: boolean; stream: boolean } | null> {
  try {
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(5000) : undefined;
    const res = await fetch('/api/coach/voice/mode', { signal });
    if (!res.ok) return null;
    const body = (await res.json()) as { mode?: unknown; stt?: unknown; turn?: unknown; turn_via?: unknown; stream?: unknown };
    return {
      mode: body?.mode === 'pipeline' || body?.mode === 'live' ? body.mode : null,
      stt: body?.stt === 'server' ? 'server' : 'google',
      // A spoken question may go by its phrase's token, ahead of its words (10.12): the coach server says
      // `turn: 'token'`, and the site's own proxy — which must pass the token on — adds `turn_via: 'site'`.
      tokenTurns: body?.stt === 'server' && body?.turn === 'token' && body?.turn_via === 'site',
      // A phrase may be heard while it is said (10.12): the coach server names the streaming recogniser it gives
      // tickets for (Hermes src/voice_stream.py); the recording's road stays every phrase's fallback.
      stream: body?.stt === 'server' && body?.stream === STREAM_PROVIDER,
    };
  } catch {
    return null;
  }
}

/** A ticket for one connection to the streaming recogniser (POST /api/coach/voice/stt-stream). Null: the server
 *  gives none — switched off, not set up, an older site; a throw: a failure that may pass. */
export async function fetchStreamTicket(locale: string): Promise<StreamTicket | null> {
  const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(6000) : undefined;
  const res = await fetch('/api/coach/voice/stt-stream', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ locale }), signal,
  });
  if (res.status === 404 || res.status === 405 || res.status === 503 || res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error(`stt-stream ${res.status}`);
  const body = (await res.json()) as Partial<StreamTicket> | null;
  if (!body || typeof body.url !== 'string' || typeof body.provider !== 'string' || !body.config || typeof body.config !== 'object') return null;
  return { provider: body.provider, url: body.url, config: body.config };
}

/** `?stream=off` in the address: this page hears by recordings only (to compare the two roads). */
export function streamChosenOff(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('stream') === 'off';
}

/** `?stt=server|google` in the address chooses the hearing for this page (to compare the two); else null. */
export function chosenSttTransport(): SttTransport | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search).get('stt');
  return q === 'server' || q === 'google' ? q : null;
}

export interface PipelineFrame {
  delta?: string;
  stage?: string;
  done?: boolean;
  /** The server's board actions of this frame: a `game` view with the move just played is read out at once. */
  board_actions?: unknown;
  /** The first sentence of the answer is read by the coach server (speech_audio, 20.11): its exact text, then its
   *  sound in `speech_audio` frames (base64 16-bit PCM, 24 kHz) and `speech_done` — Hermes src/voice_speak.py. */
  speech?: { id: number; text: string };
  speech_audio?: { id: number; pcm: string };
  speech_done?: { id: number; ok: boolean };
  /** The words of the phrase the question was asked by (a turn sent by its token, 10.12 — Hermes src/voice_turns.py). */
  heard?: string;
  voice_turn?: string;
}

/**
 * A phrase whose question goes to the coach before its words are known (10.12): the audio was sent to be heard
 * with `token`, and the chat names the same token — the coach server waits for the words itself, instead of the
 * page waiting for them here and sending them back across the ocean. `heard` resolves with the words once the
 * audio's own answer brings them; with null when there are none to ask (a noise, a refusal, the phrase asked the
 * old way after all) — the page then takes back the question it showed. `lost`: the page's word that its question
 * by token came to nothing (an older server on the way, a restart): the phrase is asked the old way.
 */
export type PendingUtterance = { token: string; heard: Promise<string | null>; lost: () => void };

/** A token for a phrase (Hermes `voice_turns.TOKEN`: 8–64 of [A-Za-z0-9_-]). */
export function newTurnToken(now: number = Date.now(), random: () => number = Math.random): string {
  const tail = Math.floor(random() * 36 ** 8).toString(36).padStart(8, '0');
  return `v${Math.floor(now).toString(36)}${tail}`;
}

export interface UsePipelineVoiceOptions {
  /** The student's utterance, final: the page sends it to the text coach. */
  onUtterance: (text: string) => void;
  /**
   * The student has finished a phrase whose words are still on their way (see `PendingUtterance`): the page asks the
   * coach by the token now. True — it will; false or absent — the phrase waits for its words and goes through
   * `onUtterance`, as before.
   */
  onPendingUtterance?: (pending: PendingUtterance) => boolean;
  /** The interface language, the fallback when the words do not tell. */
  locale?: () => string;
  /** A game against the coach is on the screen: the wait is filled rarely and briefly («Так…»), 30.11. */
  inGame?: () => boolean;
  onError?: (msg: string) => void;
}

export interface PipelineTimings {
  /** End of the student's speech → the words sent to the coach. */
  sttMs: number | null;
  /** End of the student's speech → the first sound (the filler). */
  firstSoundMs: number | null;
  /** End of the student's speech → the first spoken sentence of the answer itself. */
  firstAnswerMs: number | null;
}

const OUTPUT_SAMPLE_RATE = 24000;
const SPEECH_RMS = 0.02;
const BARGE_IN_RMS = 0.05;
const BARGE_IN_SUSTAIN_MS = 250;
const TICK_MS = 100;

/** One chunk of the answer on its way to the speaker: fetched ahead (TTS_IN_FLIGHT at a time), played in order. */
interface Piece {
  text: string;
  locale: PipelineLocale;
  parts: Int16Array[];
  played: number;     // parts already handed to playback
  started: boolean;
  done: boolean;
  server?: boolean;   // read by the coach server, its sound coming down the chat stream (20.11)
}

interface Turn {
  id: number;
  controller: AbortController;
  buffer: string;
  waiting: string[];  // short sentences held for the next one (groupChunks)
  quiet: boolean;      // the quick reaction streams: not read aloud (the filler stands for it)
  pieces: Piece[];     // the chunks queued for reading, in order; a piece leaves once it is played out
  firstQueued: boolean;  // the first chunk went alone and short, for the earliest first word
  factSpoken: boolean;   // the move of the game was read out from the server's view (movePhrase)
  spokenAnswer: boolean;
  done: boolean;
  spoke?: PipelineLocale;  // the language of the student's words that opened the turn (turnLocale)
  serverPiece?: Piece;     // the first sentence the coach server reads (PipelineFrame.speech)
  skip?: number;           // characters of the answer still to come that the server reads: not read here again
  pending?: boolean;       // asked by the phrase's token: its words are not known here yet (PendingUtterance)
}

interface LiveSessionLike {
  sendRealtimeInput: (input: { audio: { data: string; mimeType: string } }) => void;
  close: () => void;
  /** The page's own hearing (the words go through the coach server): takes the captured frames as they are. */
  push?: (pcm: ArrayBuffer, rms: number) => void;
}

/** Utterances the server failed to hear in a row before the microphone stops with a message. */
const STT_FAILURES_MAX = 2;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export default function usePipelineVoice(options: UsePipelineVoiceOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [status, setStatusState] = useState<LiveStatus>('idle');
  const statusRef = useRef<LiveStatus>('idle');
  // The steps of one exchange, for the banner over the field (tester, 19.11: «не видно, включён он или нет»,
  // «долго ждёшь»; Asan: «сделай так, чтобы прям видно было»): VoiceStage. The app has the same (pipeline-voice.ts).
  const [stage, setStage] = useState<VoiceStage>('idle');
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState<string | null>(null);
  const cuttingRef = useRef(false);
  const sttPendingRef = useRef(0);
  const levelAtRef = useRef(0);
  const levelRef = useRef(0);
  const restage = useCallback(() => {
    const st = statusRef.current;
    const turn = turnRef.current; // declared below; read only from handlers, after the hook has run
    setStage(
      st !== 'listening' ? st
        : cuttingRef.current ? 'hearing'
          : sttPendingRef.current > 0 ? 'recognizing'
            : turn && !turn.done ? 'thinking'
              : 'listening',
    );
  }, []);
  const setStatus = useCallback((s: LiveStatus) => { statusRef.current = s; setStatusState(s); restage(); }, [restage]);
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [timings, setTimings] = useState<PipelineTimings>({ sttMs: null, firstSoundMs: null, firstAnswerMs: null });
  // Whether the reading works: «quota» once a chunk was left unread for a 429 that no waiting cured, «down»
  // for a failing TTS — the page tells the student to read the text; back to «ok» on the next chunk read.
  const [ttsState, setTtsState] = useState<'ok' | 'quota' | 'down'>('ok');
  const ttsBlockedUntilRef = useRef(0);

  const streamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const sessionRef = useRef<LiveSessionLike | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The transcription connection lives about ten minutes: when this one was opened, whether the server
  // said goAway, and whether a fresh one is being opened to take over (rotationDue, 25.10).
  const openedAtRef = useRef(0);
  const goAwayRef = useRef(false);
  const rotatingRef = useRef(false);
  const rotateRef = useRef<(reason: 'soft' | 'hard') => void>(() => {});

  // The transcript as the model keeps it, and what of it was already sent.
  const transcriptRef = useRef('');
  const baselineRef = useRef('');
  // The last utterance sent from an interim transcript, and when: the model's final may replace it whole.
  const interimSentRef = useRef<{ text: string; at: number } | null>(null);
  const lastChangeAtRef = useRef(0);
  const lastSpeechAtRef = useRef<number | null>(null);
  const speechEndAtRef = useRef<number | null>(null);
  const bargeLoudMsRef = useRef(0);

  const playSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef(0);
  const turnRef = useRef<Turn | null>(null);
  const turnSeqRef = useRef(0);
  const talkLocaleRef = useRef<PipelineLocale | null>(null);  // the language of the student's last words that named one
  const fillerCacheRef = useRef<Map<string, Int16Array>>(new Map());
  const fillerMemoryRef = useRef(newFillerMemory());  // the clips said last, a game's waits passed in silence

  const isSupported =
    typeof window !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext) &&
    !!navigator?.mediaDevices?.getUserMedia;

  // ── playback ──────────────────────────────────────────────────────────────
  const stopSources = useCallback(() => {
    playSourcesRef.current.forEach((src) => {
      try { src.onended = null; src.stop(); } catch { /* already stopped */ }
    });
    playSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
  }, []);

  const enqueue = useCallback((int16: Int16Array, onFirst?: () => void) => {
    const ctx = playbackCtxRef.current;
    if (!ctx || int16.length === 0) return;
    const float = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float[i] = int16[i] / 0x8000;
    const buffer = ctx.createBuffer(1, float.length, OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(float);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime, nextPlayTimeRef.current);
    src.start(startAt);
    nextPlayTimeRef.current = startAt + buffer.duration;
    playSourcesRef.current.add(src);
    if (statusRef.current !== 'speaking') setStatus('speaking');
    onFirst?.();
    src.onended = () => {
      playSourcesRef.current.delete(src);
      const turn = turnRef.current;
      if (playSourcesRef.current.size === 0 && statusRef.current === 'speaking' && (!turn || (turn.done && turn.pieces.length === 0))) {
        setStatus('listening');
      }
    };
  }, [setStatus]);

  const endTurn = useCallback(() => {
    const turn = turnRef.current;
    if (turn) {
      turn.controller.abort();
      turn.done = true;
    }
    turnRef.current = null;
    stopSources();
    if (statusRef.current === 'speaking') setStatus('listening');
    restage();
  }, [stopSources, setStatus, restage]);

  // ── the answer, read aloud ────────────────────────────────────────────────
  // The pieces of a turn are fetched ahead, TTS_IN_FLIGHT at a time (OpenRouter answers a chunk whole, ~3 s
  // for a short one, 25.10), and played strictly in order: the head piece's parts go to the speaker as they
  // come, the next piece waits its turn with its audio already in hand.
  const drainRef = useRef<(turn: Turn) => void>(() => {});
  const startFetchesRef = useRef<(turn: Turn) => void>(() => {});

  const drain = useCallback((turn: Turn) => {
    if (turnRef.current !== turn || turn.controller.signal.aborted) return;
    while (turn.pieces.length) {
      const head = turn.pieces[0];
      for (; head.played < head.parts.length; head.played++) {
        enqueue(head.parts[head.played], () => {
          if (!turn.spokenAnswer) {
            turn.spokenAnswer = true;
            const end = speechEndAtRef.current;
            if (end !== null) setTimings((t) => ({ ...t, firstAnswerMs: Math.round(performance.now() - end) }));
          }
        });
      }
      if (!head.done) break;
      turn.pieces.shift();
    }
    if (turn.done && turn.pieces.length === 0 && playSourcesRef.current.size === 0 && statusRef.current === 'speaking') setStatus('listening');
  }, [enqueue, setStatus]);
  drainRef.current = drain;

  const fetchPiece = useCallback(async (turn: Turn, piece: Piece) => {
    piece.started = true;
    const text = speakable(piece.text);
    try {
      if (!text || turn.controller.signal.aborted) return;
      const call = () => fetch('/api/coach/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ text, locale: piece.locale }),
        signal: turn.controller.signal,
      });
      const blocked = performance.now() < ttsBlockedUntilRef.current;
      let res = await call();
      let attempt = 0;
      let waited = 0;
      while (!res.ok) {
        // The minute's quota (429) is waited out and the chunk is read in its turn — no sentence is
        // dropped from the reading (25.10); a blip (5xx) gets a second, three times. Once a chunk was
        // left unread anyway, the next ones get one try each for a minute (TTS_BLOCK_MS).
        const delay = blocked ? null : ttsRetryDelay(res.status, attempt, waited);
        if (delay === null) {
          if (res.status === 429 || res.status === 402 || res.status >= 500) {
            ttsBlockedUntilRef.current = performance.now() + TTS_BLOCK_MS;
            setTtsState(res.status === 429 ? 'quota' : 'down');
          }
          return;  // the text stands alone on the screen
        }
        console.warn('[pipeline] tts', res.status, 'waiting', delay, 'ms');
        attempt += 1;
        waited += delay;
        await new Promise((r) => setTimeout(r, delay));
        if (turn.controller.signal.aborted) return;
        res = await call();
      }
      if (!res.body) return;
      if (ttsBlockedUntilRef.current) { ttsBlockedUntilRef.current = 0; setTtsState('ok'); }
      const reader = res.body.getReader();
      let carry: Uint8Array | null = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done || turn.controller.signal.aborted) break;
        let bytes = value;
        if (carry) { const merged = new Uint8Array(carry.length + bytes.length); merged.set(carry); merged.set(bytes, carry.length); bytes = merged; carry = null; }
        const even = bytes.length - (bytes.length % 2);
        if (even < bytes.length) carry = bytes.slice(even);
        if (even > 0) {
          piece.parts.push(new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + even)));
          drainRef.current(turn);
        }
      }
    } catch {
      /* aborted by a barge-in, or the TTS is down: the text is on the screen anyway */
    } finally {
      piece.done = true;
      drainRef.current(turn);
      startFetchesRef.current(turn);
    }
  }, []);

  const startFetches = useCallback((turn: Turn) => {
    if (turnRef.current !== turn || turn.controller.signal.aborted) return;
    let inFlight = turn.pieces.filter((p) => p.started && !p.done).length;
    for (const piece of turn.pieces) {
      if (inFlight >= TTS_IN_FLIGHT) break;
      if (!piece.started) { inFlight += 1; void fetchPiece(turn, piece); }
    }
  }, [fetchPiece]);
  startFetchesRef.current = startFetches;

  // A frame belongs to the turn it was asked for: a comment still streaming after the student spoke again, or a chat
  // answer still streaming after a hand move, is not read into the new turn (audit 26.10).
  // The words of a turn asked by its phrase's token (defined with the student's words, below).
  const wordsKnownRef = useRef<(turn: Turn, text: string) => void>(() => {});
  const feedFrame = useCallback((frame: PipelineFrame, turnId?: number) => {
    const turn = turnRef.current;
    if (!turn || turn.controller.signal.aborted) return;
    if (turnId !== undefined && turn.id !== turnId) return;
    // The words of a phrase asked by its token: whichever brings them first, the audio's answer or this frame.
    if (typeof frame.heard === 'string' && frame.heard.trim()) wordsKnownRef.current(turn, frame.heard.trim());
    if (frame.stage === 'quick') turn.quiet = true;
    else if (frame.stage === 'answer') turn.quiet = false;
    // The first sentence read by the coach server (20.11): a piece of its own, its sound from the stream; its text
    // is not read here again. Ahead of the text it covers, so nothing of it is in the buffer yet.
    if (frame.speech && typeof frame.speech.text === 'string' && !turn.quiet && !turn.serverPiece && !turn.firstQueued) {
      const piece: Piece = {
        text: frame.speech.text, locale: turn.spoke ?? ((optionsRef.current.locale?.() as PipelineLocale) || 'ru'),
        parts: [], played: 0, started: true, done: false, server: true,
      };
      turn.serverPiece = piece;
      turn.skip = frame.speech.text.length;
      turn.pieces.push(piece);
      turn.firstQueued = true;
    }
    if (frame.speech_audio && turn.serverPiece && typeof frame.speech_audio.pcm === 'string') {
      const pcm = base64Pcm(frame.speech_audio.pcm);
      if (pcm.length) {
        turn.serverPiece.parts.push(pcm);
        drain(turn);
      }
    }
    if (frame.speech_done && turn.serverPiece && !turn.serverPiece.done) {
      const piece = turn.serverPiece;
      if (!frame.speech_done.ok && piece.parts.length === 0) piece.started = false;  // not read there: read it here
      else piece.done = true;
      startFetches(turn);
      drain(turn);
    }
    if (typeof frame.delta === 'string' && frame.delta && !turn.quiet) {
      let delta = frame.delta;
      if (turn.skip) {
        const cut = Math.min(turn.skip, delta.length);
        delta = delta.slice(cut);
        turn.skip -= cut;
      }
      turn.buffer += delta;
    }
    const locale = localeOf(turn.buffer || turn.waiting.join(' '), turn.spoke ?? ((optionsRef.current.locale?.() as PipelineLocale) || 'ru'));
    if (frame.board_actions && !turn.factSpoken) {
      // The server played the move and got the engine's reply before the model spoke: say so now.
      const view = gameFromActions(frame.board_actions);
      const phrase = view ? movePhrase(view, locale) : null;
      if (phrase) {
        turn.factSpoken = true;
        turn.pieces.push({ text: phrase, locale, parts: [], played: 0, started: false, done: false });
        turn.firstQueued = true;
        startFetches(turn);
      }
    }
    const { sentences, rest } = takeSentences(turn.buffer, !!frame.done);
    turn.buffer = rest;
    const all = [...turn.waiting, ...sentences];
    let chunks: string[];
    let waiting: string[];
    if (!turn.firstQueued && all.length) {
      // The first sentence goes alone and short: the first word of the answer as early as the TTS allows.
      const [head, ...tail] = all;
      const grouped = groupChunks(tail, !!frame.done);
      chunks = [...splitLong(head, FIRST_CHUNK_MAX_CHARS), ...grouped.chunks.flatMap((c) => splitLong(c))];
      waiting = grouped.waiting;
    } else {
      const grouped = groupChunks(all, !!frame.done);
      chunks = grouped.chunks.flatMap((c) => splitLong(c));
      waiting = grouped.waiting;
    }
    turn.waiting = waiting;
    for (const text of chunks) {
      turn.pieces.push({ text, locale, parts: [], played: 0, started: false, done: false });
      turn.firstQueued = true;
    }
    startFetches(turn);
    if (frame.done) {
      turn.done = true;
      drain(turn);
      restage();
    }
  }, [startFetches, drain, restage]);

  const playFiller = useCallback(async (turn: Turn, locale: PipelineLocale) => {
    // Only a wait that lasts: an answer that starts within FILLER_AFTER_MS is not announced (30.11).
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, FILLER_AFTER_MS);
      turn.controller.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    // …and only while nothing of the answer has sounded: its text may be there, its sound still on the way.
    const sounded = () => turn.spokenAnswer || turn.pieces.some((piece) => piece.parts.length > 0);
    const over = () => turn.done && turn.pieces.length === 0;  // the answer ended with nothing to read
    if (turn.controller.signal.aborted || over() || sounded()) return;
    const path = nextFiller(locale, { inGame: !!optionsRef.current.inGame?.(), soon: turn.pieces.length > 0 }, fillerMemoryRef.current);
    if (!path) return;  // a game's turn between two fillers: silence
    try {
      let pcm = fillerCacheRef.current.get(path);
      if (!pcm) {
        const res = await fetch(path, { signal: turn.controller.signal });
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        pcm = new Int16Array(buf.slice(0, buf.byteLength - (buf.byteLength % 2)));
        fillerCacheRef.current.set(path, pcm);
      }
      if (turn.controller.signal.aborted) return;
      if (over() || sounded()) return;  // the answer is already being read: no «сейчас посмотрю» after it (26.10)
      enqueue(pcm, () => {
        const end = speechEndAtRef.current;
        if (end !== null) setTimings((t) => ({ ...t, firstSoundMs: Math.round(performance.now() - end) }));
      });
    } catch {
      /* no filler: the answer's own sentences come soon */
    }
  }, [enqueue]);

  // A fresh turn: whatever was being read stops, the new answer is read from its first chunk.
  const newTurn = useCallback((): Turn => {
    const previous = turnRef.current;
    if (previous) { previous.controller.abort(); previous.done = true; }
    stopSources();
    const turn: Turn = { id: ++turnSeqRef.current, controller: new AbortController(), buffer: '', waiting: [], quiet: false, pieces: [], firstQueued: false, factSpoken: false, spokenAnswer: false, done: false };
    turnRef.current = turn;
    return turn;
  }, [stopSources]);

  /**
   * A phrase of the system's own, said now — the move the student made by hand with the engine's reply
   * («е четыре. Отвечаю е пять.», 26.10). With `more`, the coach's comment streams into the same turn
   * (feedFrame) after it; without, the turn ends with the phrase.
   */
  const announce = useCallback((text: string, more = false): number | undefined => {
    // The reading needs the speaker, not the transcription session (a move made during its reconnect is still said).
    if (!text.trim() || !playbackCtxRef.current) return undefined;
    const turn = newTurn();
    const locale = localeOf(text, (optionsRef.current.locale?.() as PipelineLocale) || 'ru');
    turn.pieces.push({ text, locale, parts: [], played: 0, started: false, done: false });
    turn.firstQueued = true;
    turn.factSpoken = true;
    speechEndAtRef.current = null;
    setTimings({ sttMs: null, firstSoundMs: null, firstAnswerMs: null });
    startFetches(turn);
    if (!more) { turn.done = true; drain(turn); }
    return turn.id;
  }, [newTurn, startFetches, drain]);

  /** The turn now being read, for a stream that feeds it (feedFrame's turnId). */
  const currentTurnId = useCallback(() => turnRef.current?.id, []);

  // ── the student's words ───────────────────────────────────────────────────
  /** What the words of a turn decide, once they are known: the time they took, the language, the wait's filler. */
  const wordsOf = useCallback((turn: Turn, text: string) => {
    const end = speechEndAtRef.current;
    setTimings({ sttMs: end !== null ? Math.round(performance.now() - end) : null, firstSoundMs: null, firstAnswerMs: null });
    const locale = turnLocale(text, (optionsRef.current.locale?.() as PipelineLocale) || 'ru', talkLocaleRef.current);
    if (!looksLikeMove(text)) talkLocaleRef.current = locale;
    turn.spoke = locale;
    setHeard(text);
    restage();
    // No «сейчас посмотрю» before a silence (the TTS is down) nor before a move: its own phrase comes within a second.
    if (performance.now() >= ttsBlockedUntilRef.current && !looksLikeMove(text)) void playFiller(turn, locale);
  }, [playFiller, restage]);

  const sendUtterance = useCallback((text: string) => {
    const turn = newTurn();
    wordsOf(turn, text);
    try {
      optionsRef.current.onUtterance(text);
    } catch (err) {
      console.error('[pipeline] onUtterance failed', err);
    }
  }, [newTurn, wordsOf]);

  const sendUtteranceRef = useRef(sendUtterance);
  sendUtteranceRef.current = sendUtterance;

  /** The words of a turn asked by its phrase's token have come (the audio's answer, or the stream's `heard`). */
  wordsKnownRef.current = (turn: Turn, text: string) => {
    if (!turn.pending || turnRef.current !== turn || turn.controller.signal.aborted) return;
    turn.pending = false;
    wordsOf(turn, text);
  };

  // The coach server and the site take a question by its phrase's token (fetchServerVoice().tokenTurns, read when
  // the conversation opens); and the page's word that one such question came to nothing — the rest of the
  // conversation waits for its words.
  const tokenTurnsRef = useRef(false);
  const tokenTurnsRefusedRef = useRef(false);
  // The coach server gives tickets for a streaming recogniser (fetchServerVoice().stream, read with the above).
  const sttStreamRef = useRef(false);

  /**
   * The question of a phrase goes by its token, ahead of its words (10.12). The turn opens now — whatever was being
   * read stops, as it would when the words came. Null: the page does not ask this way.
   */
  const askAhead = useCallback((token: string): { turn: Turn; settle: (text: string | null) => void; lost: () => boolean } | null => {
    const ask = optionsRef.current.onPendingUtterance;
    if (!ask) return null;
    let resolve!: (text: string | null) => void;
    const heardWords = new Promise<string | null>((r) => (resolve = r));
    let lost = false;
    let words: string | null = null;
    const turn = newTurn();
    turn.pending = true;
    setTimings({ sttMs: null, firstSoundMs: null, firstAnswerMs: null });
    const pending: PendingUtterance = {
      token,
      heard: heardWords,
      lost: () => {
        if (lost) return;
        lost = true;
        tokenTurnsRefusedRef.current = true;
        console.warn('[pipeline] the question by token was lost; asking with the words');
        // The words are here already: asked now, the old way. Not yet: `hear` asks when they come.
        if (words !== null && turnRef.current === turn) sendUtteranceRef.current(words);
      },
    };
    let taken = false;
    try {
      taken = ask(pending) === true;
    } catch (err) {
      console.error('[pipeline] onPendingUtterance failed', err);
    }
    if (!taken) {
      resolve(null);
      return null;
    }
    let settled = false;
    return {
      turn,
      lost: () => lost,
      // Once: the words, or null. A second call (the `finally` of `hear`) changes nothing.
      settle: (text) => {
        if (settled) return;
        settled = true;
        words = text;
        resolve(text);
      },
    };
  }, [newTurn]);

  const tick = useCallback(() => {
    const now = performance.now();
    const transcript = transcriptRef.current;
    if (sessionRef.current && !sessionRef.current.push && !rotatingRef.current) {
      const due = rotationDue(now, openedAtRef.current, lastSpeechAtRef.current, newWords(transcript, baselineRef.current) !== '', goAwayRef.current);
      if (due) rotateRef.current(due);
    }
    if (!utteranceReady(transcript, now, lastChangeAtRef.current, lastSpeechAtRef.current)) return;
    const words = newWords(transcript, baselineRef.current);
    baselineRef.current = transcript;
    if (!words) return;
    interimSentRef.current = { text: words, at: now };
    sendUtterance(words);
  }, [sendUtterance]);

  // ── media ─────────────────────────────────────────────────────────────────
  const acquireMedia = useCallback(async () => {
    const Ctor = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    if (!Ctor) throw new Error('AudioContext is not available');
    if (!streamRef.current) {
      streamRef.current = await getMicrophone({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    }
    if (!captureCtxRef.current) captureCtxRef.current = new Ctor();
    if (!playbackCtxRef.current) playbackCtxRef.current = new Ctor({ sampleRate: OUTPUT_SAMPLE_RATE });
    for (const ctx of [captureCtxRef.current, playbackCtxRef.current]) {
      if (ctx.state !== 'running') { try { await ctx.resume(); } catch { /* fine */ } }
    }
  }, []);

  const cleanup = useCallback(() => {
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
    endTurn();
    try { workletNodeRef.current?.port && (workletNodeRef.current.port.onmessage = null); workletNodeRef.current?.disconnect(); } catch { /* fine */ }
    try { sourceNodeRef.current?.disconnect(); } catch { /* fine */ }
    workletNodeRef.current = null;
    sourceNodeRef.current = null;
    try { sessionRef.current?.close(); } catch { /* fine */ }
    sessionRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    for (const ref of [captureCtxRef, playbackCtxRef]) {
      try { void ref.current?.close(); } catch { /* fine */ }
      ref.current = null;
    }
    transcriptRef.current = '';
    baselineRef.current = '';
    cuttingRef.current = false;
    sttPendingRef.current = 0;
    levelRef.current = 0;
    setLevel(0);
    setHeard(null);
  }, [endTurn]);

  const fail = useCallback((msg: string) => {
    cleanup();
    setError(msg);
    setStatus('error');
    setIsActive(false);
    try { optionsRef.current.onError?.(msg); } catch { /* fine */ }
  }, [cleanup, setStatus]);

  const failRef = useRef(fail);
  failRef.current = fail;

  const prepare = useCallback(async () => {
    try {
      await acquireMedia();
    } catch (err) {
      fail(err instanceof Error && /NotAllowed|Permission/i.test(err.message) ? 'Нет доступа к микрофону' : 'Микрофон недоступен');
      throw err;
    }
  }, [acquireMedia, fail]);

  // One transcription connection: a fresh token (each is for one connection), the Live model that only
  // transcribes, and the callbacks that act only while this connection is the current one.
  const openStt = useCallback(async (): Promise<LiveSessionLike> => {
    const res = await fetch('/api/coach/live-token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ mode: 'stt', locale: optionsRef.current.locale?.() || 'ru' }),
    });
    if (!res.ok) throw new Error(`token ${res.status}`);
    const { token, model, transcription } = (await res.json()) as { token: string; model: string; transcription?: Record<string, unknown> };
    const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1alpha' } });
    const holder: { s: LiveSessionLike | null } = { s: null };
    const session = (await ai.live.connect({
        model,
        config: { inputAudioTranscription: transcription ?? {} } as never,
        callbacks: {
          onopen: () => { /* connected */ },
          onmessage: (m: unknown) => {
            if (holder.s && sessionRef.current !== holder.s) return;  // an old connection on its way out
            if ((m as { goAway?: unknown }).goAway) {
              goAwayRef.current = true;  // the server will close this connection soon: a fresh one takes over in a quiet moment
              console.info('[pipeline] stt goAway');
            }
            const sc = (m as { serverContent?: Record<string, unknown> }).serverContent;
            if (!sc) return;
            const interim = (sc.interimInputTranscription as { text?: string } | undefined)?.text;
            const final = (sc.inputTranscription as { text?: string } | undefined)?.text;
            const text = final ?? interim;
            if (typeof text === 'string' && text && text !== transcriptRef.current) {
              // A shorter text than the baseline: the model began a new transcript — start over.
              if (baselineRef.current && !text.startsWith(baselineRef.current.slice(0, 8))) baselineRef.current = '';
              transcriptRef.current = text;
              lastChangeAtRef.current = performance.now();
            }
            if (typeof final === 'string' && final.trim()) {
              // The model's final transcript: the utterance goes now (the interim fallback waits longer).
              const sent = interimSentRef.current;
              const whole = newWords(final, '');
              if (sent && performance.now() - sent.at < INTERIM_REPLACE_MS && extendsSentText(whole, sent.text)) {
                // The interim text went out a moment ago and this is the same utterance, whole: the partial
                // turn is replaced (the page aborts it), not followed by its tail as a second turn.
                interimSentRef.current = null;
                baselineRef.current = final;
                transcriptRef.current = final;
                sendUtteranceRef.current(whole);
              } else if (sent && performance.now() - sent.at < INTERIM_REPLACE_MS && sameSentText(whole, sent.text)) {
                // The final is the interim text that already went, re-cased or re-punctuated: its turn stands.
                interimSentRef.current = null;
                baselineRef.current = final;
                transcriptRef.current = final;
              } else {
                const words = newWords(final, baselineRef.current);
                baselineRef.current = final;
                transcriptRef.current = final;
                interimSentRef.current = null;
                if (words) sendUtteranceRef.current(words);
              }
            }
            const activity = (sc.voiceActivity as { speechState?: string } | undefined)?.speechState;
            if (activity === 'SPEECH') {
              lastSpeechAtRef.current = performance.now();
              if (statusRef.current === 'speaking') endTurn();  // barge-in: the student talks over the coach
            }
          },
          onerror: (e: unknown) => console.warn('[pipeline] stt error', e),
          onclose: () => {
            if (!holder.s || sessionRef.current !== holder.s) return;  // closed on purpose (a swap, or the stop)
            sessionRef.current = null;
            if (statusRef.current !== 'idle' && tickRef.current) void reconnectRef.current();
          },
        },
      })) as unknown as LiveSessionLike;
    holder.s = session;
    openedAtRef.current = performance.now();
    goAwayRef.current = false;
    return session;
  }, [endTurn]);

  // The page's own hearing (18.11): no connection to keep — the capture's frames go through the utterance cutter,
  // each utterance to the coach server (POST /api/coach/voice/stt → Hermes → OpenRouter), its text to the coach.
  // Utterances are heard in the order they were said; the language named is the talk's (a wrong one costs
  // accuracy: Kazakh without its name was 23 % wrong words against 12 %).
  const openServerStt = useCallback((): LiveSessionLike => {
    const cutter = new UtteranceCutter();
    let closed = false;
    let failures = 0;
    let queue: Promise<void> = Promise.resolve();
    type Heard = { ok: boolean; status: number; text: string };
    const askStt = async (pcm: Int16Array, token?: string): Promise<Heard> => {
      const locale = talkLocaleRef.current ?? ((optionsRef.current.locale?.() as PipelineLocale) || 'ru');
      // `X-Voice-Turn`: the phrase's token, when its question will be asked by it (10.12).
      const headers: Record<string, string> = { 'Content-Type': 'audio/wav', 'X-Voice-Locale': locale, ...(token ? { 'X-Voice-Turn': token } : {}) };
      const init = { method: 'POST', headers, body: wavBytes(pcm) };
      // Straight to the coach server when the direct path is on (23.11), else — and on any failure — the site's.
      const res = (await directPost('voice/stt', init)) ?? (await fetch('/api/coach/voice/stt', { ...init, credentials: 'include' }));
      const text = res.ok ? String(((await res.json().catch(() => ({}))) as { text?: unknown })?.text ?? '').trim() : '';
      return { ok: res.ok, status: res.status, text };
    };
    // The phrase heard ahead after a short quiet (UtteranceCutter's early send, 20.11): its answer is the phrase's
    // when nothing was said after it — a refusal included; one that never came back (the network) is asked again.
    type Ahead = { answer: Promise<Heard | null>; token?: string; streamed?: Promise<string | null> };
    const ahead = new Map<number, Ahead>();
    // The streaming recogniser (10.12): opened as the conversation opens, it hears each utterance while it is said.
    const ear = sttStreamRef.current
      ? new StreamEar({
          ticket: () => fetchStreamTicket(talkLocaleRef.current ?? ((optionsRef.current.locale?.() as PipelineLocale) || 'ru')),
          socket: (url) => {
            const ws = new WebSocket(url);
            ws.binaryType = 'arraybuffer';
            return ws as unknown as StreamSocket;
          },
          now: () => performance.now(),
          setTimer: (fn, ms) => setTimeout(fn, ms),
          clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
          log: (msg, detail) => console.info(msg, detail ?? ''),
        })
      : null;
    ear?.open();
    const byRecording = (pcm: Int16Array): Ahead => {
      // The phrase's token, when its question may go ahead of its words (10.12): the coach server keeps the words
      // for the question that names it.
      const token =
        optionsRef.current.onPendingUtterance && tokenTurnsRef.current && !tokenTurnsRefusedRef.current ? newTurnToken() : undefined;
      return { token, answer: askStt(pcm, token).catch(() => null) };
    };
    const hearAhead = (pcm: Int16Array): Ahead => {
      // The stream has heard this phrase as it was said: its words are a moment away. Only when they do not come
      // (null) does the recording go, as it always did.
      const streamed = ear?.finalize() ?? null;
      if (!streamed) return byRecording(pcm);
      const entry: Ahead = { answer: Promise.resolve(null) };
      entry.streamed = streamed.then((text) => {
        if (text === null && !closed) Object.assign(entry, byRecording(pcm));
        return text;
      });
      return entry;
    };
    const hear = async (pcm: Int16Array, early?: Ahead) => {
      if (closed) return;
      sttPendingRef.current += 1;
      restage();
      let asked: ReturnType<typeof askAhead> = null;
      try {
        // Heard by the stream: the words are here before the student was known to have finished — the question
        // goes with them, as a typed one does. «» is a noise: nothing is asked.
        const streamed = early?.streamed ? await early.streamed : null;
        if (closed) return;
        if (streamed !== null) {
          failures = 0;
          if (streamed) sendUtteranceRef.current(streamed);
          return;
        }
        // The student has finished and the phrase is already at the transcriber under a token: the question goes now.
        asked = early?.token && !tokenTurnsRefusedRef.current ? askAhead(early.token) : null;
        const known = early ? await early.answer : null;
        if (closed) return;
        // The audio never came back (the network): the question asked by its token is taken back at once — the
        // phrase is heard again below and asked with its words.
        if (asked && !known) asked.settle(null);
        const answer = known ?? (await askStt(pcm));
        if (closed) return;
        if (!answer.ok) throw new Error(`stt ${answer.status}`);
        failures = 0;
        const text = answer.text;
        if (asked && known && text && !asked.lost()) {
          // Asked by its token: the words only fill in what the page shows; the stream is already on its way.
          asked.settle(text);
          wordsKnownRef.current(asked.turn, text);
          return;
        }
        // Not asked ahead, or that question came to nothing: the words go to the coach themselves.
        asked?.settle(null);
        if (text && !closed) sendUtteranceRef.current(text);
        else if (asked && turnRef.current === asked.turn) endTurn();
      } catch (err) {
        asked?.settle(null);
        if (asked && turnRef.current === asked.turn) endTurn();
        if (closed) return;
        failures += 1;
        console.warn('[pipeline] the utterance was not heard', err);
        if (failures >= STT_FAILURES_MAX || /stt 402/.test(String(err))) failRef.current('Распознавание речи сейчас недоступно — продолжайте текстом.');
      } finally {
        asked?.settle(null); // whatever way this ended without the words: the page takes its question back
        sttPendingRef.current = Math.max(0, sttPendingRef.current - 1);
        if (!closed) restage();
      }
    };
    openedAtRef.current = performance.now();
    goAwayRef.current = false;
    return {
      push: (buffer, rms) => {
        if (closed) return;
        const wasSpeaking = cutter.speaking;
        const step = cutter.push(new Int16Array(buffer), rms, statusRef.current === 'speaking' ? BARGE_IN_RMS : SPEECH_RMS);
        if (cutter.speaking !== cuttingRef.current) {
          cuttingRef.current = cutter.speaking;
          restage();
        }
        // The student talks over the coach: his turn ends (Google's stream said so with its voice activity).
        if (step.started && statusRef.current === 'speaking') endTurn();
        // The stream hears the utterance as it is said: its opening, then every frame while it goes on.
        if (ear) {
          if (step.started && step.opening) ear.begin(step.opening);
          else if (cutter.speaking) ear.feed(new Int16Array(buffer));
          else if (wasSpeaking && !step.utterance) ear.end(); // too short to be a phrase: dropped
        }
        if (step.early) {
          if (ahead.size > 4) ahead.clear(); // the ones a student talked past
          ahead.set(step.early.id, hearAhead(step.early.pcm));
        }
        if (step.utterance) {
          const pcm = step.utterance;
          const early = step.sameAsEarly !== undefined ? ahead.get(step.sameAsEarly) : undefined;
          ahead.clear();
          ear?.end();
          queue = queue.then(() => hear(pcm, early));
        }
      },
      sendRealtimeInput: () => { /* the frames come through push */ },
      close: () => { closed = true; cutter.reset(); ear?.close(); },
    };
  }, [endTurn, restage, askAhead]);

  // A fresh connection takes over before this one's lifetime ends: opened first, swapped in, the old one
  // closed. «hard» (overdue, the student still talking): the words heard so far go to the coach first.
  const rotate = useCallback(async (reason: 'soft' | 'hard') => {
    if (rotatingRef.current || !sessionRef.current) return;
    rotatingRef.current = true;
    try {
      const fresh = await openStt();
      const old = sessionRef.current;
      if (!tickRef.current || !old) { try { fresh.close(); } catch { /* fine */ } return; }
      if (reason === 'hard') {
        const words = newWords(transcriptRef.current, baselineRef.current);
        if (words) sendUtteranceRef.current(words);
      }
      transcriptRef.current = '';
      baselineRef.current = '';
      sessionRef.current = fresh;
      try { old.close(); } catch { /* fine */ }
      console.info('[pipeline] stt connection rotated', reason);
    } catch (err) {
      console.warn('[pipeline] stt rotation failed, trying again later', err);
      openedAtRef.current += STT_ROTATE_RETRY_MS;
    } finally {
      rotatingRef.current = false;
    }
  }, [openStt]);
  rotateRef.current = rotate;

  // The connection dropped on its own: a new one, a few tries; what was heard before the drop goes to the
  // coach; only when every try fails does the microphone stop with a message.
  const reconnect = useCallback(async () => {
    if (statusRef.current === 'listening') setStatus('connecting');
    for (let i = 0; i < STT_RECONNECT_DELAYS_MS.length; i++) {
      await new Promise((r) => setTimeout(r, STT_RECONNECT_DELAYS_MS[i]));
      if (!tickRef.current) return;  // stopped meanwhile
      try {
        const fresh = await openStt();
        if (!tickRef.current) { try { fresh.close(); } catch { /* fine */ } return; }
        const words = newWords(transcriptRef.current, baselineRef.current);
        transcriptRef.current = '';
        baselineRef.current = '';
        sessionRef.current = fresh;
        if (statusRef.current === 'connecting') setStatus('listening');
        console.warn('[pipeline] stt reconnected after a drop, try', i + 1);
        if (words) sendUtteranceRef.current(words);
        return;
      } catch (err) {
        console.warn('[pipeline] stt reconnect failed, try', i + 1, err);
      }
    }
    fail('Соединение прервалось — нажмите микрофон ещё раз');
  }, [openStt, fail, setStatus]);
  const reconnectRef = useRef(reconnect);
  reconnectRef.current = reconnect;

  const connect = useCallback(async () => {
    if (sessionRef.current) return;
    setError(null);
    fillerMemoryRef.current = newFillerMemory();
    setStatus('connecting');
    // The direct path's pass (23.11) is asked now, beside the microphone: the first phrase does not wait for it.
    warmDirect();
    try {
      await acquireMedia();
      // Who hears is the coach server's to say (GET /api/coach/voice/mode), unless the address chose.
      // No answer about who hears (slow, failed): the server — Google is the way back only when the server says so
      // (COACH_VOICE_STT=off). Defaulting to Google sent a slow answer into a Google that has no credit: «Голосовой
      // режим сейчас недоступен» on the first tap (tester, 19.11).
      const server = await fetchServerVoice();
      tokenTurnsRef.current = server?.tokenTurns === true;
      sttStreamRef.current = server?.stream === true && !streamChosenOff();
      tokenTurnsRefusedRef.current = false;
      const transport = chosenSttTransport() ?? server?.stt ?? 'server';
      sessionRef.current = transport === 'server' ? openServerStt() : await openStt();
      console.info('[pipeline] hearing through', transport);

      const ctx = captureCtxRef.current!;
      const stream = streamRef.current!;
      await ctx.audioWorklet.addModule('/worklets/pcm-capture-processor.js');
      const source = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'pcm-capture-processor');
      sourceNodeRef.current = source;
      workletNodeRef.current = node;
      node.port.onmessage = (ev: MessageEvent) => {
        const data = ev.data as { pcm: ArrayBuffer; rms: number };
        if (!data?.pcm) return;
        const now = performance.now();
        // The meter: at most ten times a second, √-scaled so a quiet voice shows too (the app's showLevel).
        if (now - levelAtRef.current >= LEVEL_EVERY_MS) {
          levelAtRef.current = now;
          const next = Math.min(1, Math.sqrt(data.rms / LEVEL_FULL_RMS));
          if (Math.abs(next - levelRef.current) >= 0.03) { levelRef.current = next; setLevel(next); }
        }
        if (data.rms > SPEECH_RMS) {
          lastSpeechAtRef.current = now;
          speechEndAtRef.current = now;
        }
        if (statusRef.current === 'speaking') {
          if (data.rms > BARGE_IN_RMS) {
            bargeLoudMsRef.current += (data.pcm.byteLength / 2 / 16000) * 1000;
            if (bargeLoudMsRef.current >= BARGE_IN_SUSTAIN_MS) { bargeLoudMsRef.current = 0; endTurn(); }
          } else {
            bargeLoudMsRef.current = 0;
          }
        }
        const session = sessionRef.current;
        if (session?.push) {
          session.push(data.pcm, data.rms);
          return;
        }
        try {
          session?.sendRealtimeInput({ audio: { data: toBase64(data.pcm), mimeType: 'audio/pcm;rate=16000' } });
        } catch { /* closing */ }
      };
      source.connect(node);
      node.connect(ctx.destination);
      tickRef.current = setInterval(tick, TICK_MS);
      setIsActive(true);
      setStatus('listening');
    } catch (err) {
      console.error('[pipeline] connect failed', err);
      fail('Голосовой режим сейчас недоступен — продолжайте текстом.');
    }
  }, [acquireMedia, fail, setStatus, tick, endTurn, openStt, openServerStt]);

  const disconnect = useCallback(() => {
    cleanup();
    setIsActive(false);
    setStatus('idle');
  }, [cleanup, setStatus]);

  useEffect(() => () => cleanup(), [cleanup]);

  return { status, stage, level, heard, isSupported, isActive, error, timings, ttsState, prepare, connect, disconnect, feedFrame, announce, currentTurnId };
}
