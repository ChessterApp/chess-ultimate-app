/**
 * The spoken filler (30.11). Voice message of 30.11, from testing the audio mode with students: «he now says
 * „Секунду, гляну на доску“ after every request — it gets on the nerves, most of all in a long game; drop it, replace
 * it or vary the phrases». One of three clips played at once after every request that was not a move.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  FILLERS, FILLER_AFTER_MS, FILLER_KEEP, GAME_FILLER_EVERY, newFillerMemory, nextFiller, type PipelineLocale,
} from '../voice-pipeline';

const LOCALES: PipelineLocale[] = ['ru', 'kk', 'en'];
/** Picks spread over the pool, the same every run. */
const picks = (n: number) => Array.from({ length: n }, (_, i) => ((i * 0.6180339887) % 1));

describe('the spoken filler', () => {
  it('waits two seconds for the answer before it speaks', () => {
    expect(FILLER_AFTER_MS).toBe(2000);
  });

  it('has a pool of at least eight phrases for a question and five short ones for a game, in every language', () => {
    for (const locale of LOCALES) {
      expect(FILLERS[locale].long.length).toBeGreaterThanOrEqual(8);
      expect(FILLERS[locale].short.length).toBeGreaterThanOrEqual(5);
      expect(new Set([...FILLERS[locale].long, ...FILLERS[locale].short]).size)
        .toBe(FILLERS[locale].long.length + FILLERS[locale].short.length);
    }
  });

  it('no longer says «Секунду, гляну на доску»', () => {
    expect(FILLERS.ru.long).not.toContain('/voice/fillers/ru-2.pcm');
    expect(FILLERS.ru.short).not.toContain('/voice/fillers/ru-2.pcm');
  });

  it('every clip is a recording in the site\'s public folder (the app fetches the same paths)', () => {
    for (const locale of LOCALES) {
      for (const path of [...FILLERS[locale].long, ...FILLERS[locale].short]) {
        const file = join(process.cwd(), 'public', path);
        expect(existsSync(file), path).toBe(true);
        expect(statSync(file).size, path).toBeGreaterThan(24000);  // half a second of 24 kHz 16-bit sound at least
      }
    }
    // the clips older builds of the app ask for by name are still there
    for (const old of ['ru-1', 'ru-2', 'ru-3', 'kk-1', 'kk-2', 'en-1', 'en-2']) {
      expect(existsSync(join(process.cwd(), 'public', 'voice', 'fillers', `${old}.pcm`)), old).toBe(true);
    }
  });

  it('outside a game: a phrase every time, and none of the last three again', () => {
    for (const locale of LOCALES) {
      const memory = newFillerMemory();
      const said: string[] = [];
      for (const pick of picks(60)) {
        const clip = nextFiller(locale, { inGame: false, soon: false }, memory, pick);
        expect(clip).not.toBeNull();
        expect(FILLERS[locale].long).toContain(clip);
        expect(said.slice(-FILLER_KEEP)).not.toContain(clip);
        said.push(clip as string);
      }
      expect(new Set(said).size).toBe(FILLERS[locale].long.length);  // the whole pool is heard
    }
  });

  it('the same pick twice does not give the same phrase twice', () => {
    const memory = newFillerMemory();
    const first = nextFiller('ru', { inGame: false, soon: false }, memory, 0);
    const second = nextFiller('ru', { inGame: false, soon: false }, memory, 0);
    const third = nextFiller('ru', { inGame: false, soon: false }, memory, 0);
    expect(new Set([first, second, third]).size).toBe(3);
  });

  it('the answer\'s text is there and only its sound is on the way: a short one', () => {
    const memory = newFillerMemory();
    for (const pick of picks(10)) {
      expect(FILLERS.ru.short).toContain(nextFiller('ru', { inGame: false, soon: true }, memory, pick));
    }
    expect(FILLERS.kk.short).toContain(nextFiller('kk', { inGame: false, soon: true }, newFillerMemory(), 0.3));
  });

  it('in a game: a short one, and only one in three of the waits', () => {
    const memory = newFillerMemory();
    const said = picks(12).map((pick) => nextFiller('ru', { inGame: true, soon: false }, memory, pick));
    expect(said.map((clip) => clip !== null)).toEqual(
      [true, false, false, true, false, false, true, false, false, true, false, false]);
    expect(GAME_FILLER_EVERY).toBe(3);
    const spoken = said.filter((clip): clip is string => clip !== null);
    for (const clip of spoken) expect(FILLERS.ru.short).toContain(clip);
    expect(new Set(spoken).size).toBe(spoken.length);  // four fillers of a game, four different ones
  });

  it('a question after the game is answered with a phrase again, and a new game starts with its «Так…»', () => {
    const memory = newFillerMemory();
    expect(nextFiller('en', { inGame: true, soon: false }, memory, 0.1)).not.toBeNull();
    expect(nextFiller('en', { inGame: true, soon: false }, memory, 0.1)).toBeNull();
    expect(FILLERS.en.long).toContain(nextFiller('en', { inGame: false, soon: false }, memory, 0.1));
    expect(nextFiller('en', { inGame: true, soon: false }, memory, 0.1)).toBeNull();     // still the same game's count
    expect(FILLERS.en.short).toContain(nextFiller('en', { inGame: true, soon: false }, memory, 0.1));
    expect(nextFiller('kk', { inGame: true, soon: false }, newFillerMemory(), 0.5)).not.toBeNull();  // a new voice session: a new count
  });
});
