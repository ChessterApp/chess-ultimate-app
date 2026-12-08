import { describe, it, expect } from 'vitest';
import { GAME_STRENGTHS, eloLevel, moveVerdict, coachRemark, movesWentBack, nearestStrengthIndex, rematchOptions } from '../play';
import type { GameStateView } from '../boards-api';

describe('eloLevel', () => {
  it('names every offered strength', () => {
    expect(GAME_STRENGTHS.map(eloLevel)).toEqual([
      'novice', 'novice', 'amateur', 'amateur', 'club', 'expert', 'expert', 'master', 'master',
    ]);
  });

  it('snaps a rating to the nearest offered strength', () => {
    expect(GAME_STRENGTHS[nearestStrengthIndex(1234)]).toBe(1200);
    expect(GAME_STRENGTHS[nearestStrengthIndex(100)]).toBe(600);
    expect(GAME_STRENGTHS[nearestStrengthIndex(3000)]).toBe(2500);
  });
});

const student = (o: Partial<NonNullable<GameStateView['student']>>) => ({
  san: 'Nf3', uci: 'g1f3', verdict: 'ok' as const, cp_loss: 0, eval_after: 20, best: null, ...o,
});

describe('moveVerdict', () => {
  it('badges a mistake on the destination square', () => {
    expect(moveVerdict(student({ san: 'h4', uci: 'h2h4', verdict: 'blunder', best: 'e4' }))).toEqual({
      kind: 'blunder', square: 'h4', san: 'h4', best: 'e4',
    });
    expect(moveVerdict(student({ verdict: 'inaccuracy' }))?.kind).toBe('inaccuracy');
  });

  it('marks the engine’s best move, says nothing about an ordinary one', () => {
    expect(moveVerdict(student({ best: 'Nf3' }))?.kind).toBe('best');
    expect(moveVerdict(student({ best: 'e4' }))).toBeNull();
    expect(moveVerdict(null)).toBeNull();
  });

  it('uses the destination of a promotion', () => {
    expect(moveVerdict(student({ uci: 'a7a8q', verdict: 'mistake' }))?.square).toBe('a8');
  });
});

describe('rematchOptions', () => {
  const game = { student_color: 'black', engine_elo: 1800, comment_mode: 'every' } as GameStateView;
  it('replays the last start settings (a random colour stays random)', () => {
    const last = { color: 'random', elo: 1500, comment_mode: 'quiet' } as const;
    expect(rematchOptions(game, last)).toEqual(last);
  });
  it('falls back to the finished game', () => {
    expect(rematchOptions(game, null)).toEqual({ color: 'black', elo: 1800, comment_mode: 'every' });
  });
  it('plays a game from a set position again from that position (tester 08.12)', () => {
    const KPK = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    const fromPosition = { student_color: 'white', engine_elo: 1200, comment_mode: 'quiet', start_fen: KPK } as GameStateView;
    // the chat started it: the last start's settings are an earlier game's
    const earlier = { color: 'black', elo: 1500, comment_mode: 'every' } as const;
    expect(rematchOptions(fromPosition, earlier)).toEqual({ color: 'white', elo: 1200, comment_mode: 'quiet', start_fen: KPK });
    expect(rematchOptions(fromPosition, null)).toEqual({ color: 'white', elo: 1200, comment_mode: 'quiet', start_fen: KPK });
    // …and an ordinary game never takes the position of an earlier rematch
    const rematched = { color: 'white', elo: 1200, comment_mode: 'quiet', start_fen: KPK } as const;
    expect(rematchOptions(game, rematched)).toEqual({ color: 'white', elo: 1200, comment_mode: 'quiet' });
  });
});

describe('coachRemark', () => {
  it('keeps every sentence, without markdown', () => {
    expect(coachRemark('**Рановато** для Ng5. Отвечу d5!\n\nСмотри [сюда](https://x.y).')).toBe(
      'Рановато для Ng5. Отвечу d5! Смотри сюда.'
    );
  });

  it('caps a long remark at a word boundary', () => {
    const out = coachRemark('слово '.repeat(200));
    expect(out.length).toBeLessThanOrEqual(600);
    expect(out.endsWith('слово…')).toBe(true);
  });

  it('a 300-char remark is kept whole', () => {
    const text = 'Ты верно развиваешь коня. '.repeat(11).trim();
    expect(text.length).toBeGreaterThan(280);
    expect(coachRemark(text)).toBe(text);
  });

  it('nothing but markdown is empty', () => {
    expect(coachRemark('```\ncode\n```')).toBe('');
  });
});

describe('movesWentBack — what the coach said of moves that are gone (tester 25.11)', () => {
  const game = ['e4', 'e5', 'd4', 'exd4', 'Qxd4', 'Nc6', 'Qd3', 'Nd4', 'Qxd4', 'Nf6', 'Bd2', 'Bc5', 'Qxc5'];

  it('a move played, or the same moves again, is not a step back', () => {
    expect(movesWentBack(game.slice(0, 11), game)).toBe(false);
    expect(movesWentBack(game, [...game])).toBe(false);
    expect(movesWentBack([], ['e4'])).toBe(false);
  });

  it('«Вернуть» is: the hint about the queen on c5 is about a board no longer shown', () => {
    expect(movesWentBack(game, game.slice(0, 11))).toBe(true);
  });

  it('a side line continued is: the moves from where it left are other moves', () => {
    expect(movesWentBack(['e4', 'e5', 'Nf3'], ['e4', 'e5', 'Bc4', 'Nc6'])).toBe(true);
  });

  it('a link in a remark is its text (the peek reads it the same way)', () => {
    expect(coachRemark('Открыл урок — [«Троекратное повторение позиции»](https://chesster.io/learn/c/l).', 400)).toBe(
      'Открыл урок — «Троекратное повторение позиции».',
    );
  });
});
