import { describe, expect, it } from 'vitest'
import { botEngine, CHESSTER_ROSTER, getRosterBots } from '../bots'
import { EMPIRE_COACHES } from '../empireCoaches'

const coach = (n: number) => EMPIRE_COACHES[n - 1]

describe('botEngine', () => {
  it('keeps the rating rule for Chesster bots: Maia up to 2000, Stockfish above', () => {
    for (const bot of getRosterBots(CHESSTER_ROSTER)) {
      expect(bot.engine).toBeUndefined()
      expect(botEngine(bot)).toEqual(
        bot.rating <= 2000
          ? { kind: 'maia', maiaInput: bot.rating }
          : { kind: 'stockfish', uciElo: bot.rating },
      )
    }
  })

  it('pins the FIDE-calibrated engine for each real coach', () => {
    expect(botEngine(coach(13))).toEqual({ kind: 'maia', maiaInput: 2200 })
    expect(botEngine(coach(14))).toEqual({ kind: 'maia', maiaInput: 2200 })
    expect(botEngine(coach(15))).toEqual({ kind: 'stockfish', uciElo: 1590 })
    expect(botEngine(coach(16))).toEqual({ kind: 'stockfish', uciElo: 2475 })
    expect(botEngine(coach(8))).toEqual({ kind: 'maia', maiaInput: 2600 })
    expect(botEngine(coach(2))).toEqual({ kind: 'maia', maiaInput: 2600 })
    expect(botEngine(coach(6))).toEqual({ kind: 'stockfish', uciElo: 1530 })
    expect(botEngine(coach(10))).toEqual({ kind: 'stockfish', uciElo: 1550 })
    expect(botEngine(coach(4))).toEqual({ kind: 'stockfish', uciElo: 1600 })
    expect(botEngine(coach(9))).toEqual({ kind: 'stockfish', uciElo: 1600 })
    expect(botEngine(coach(11))).toEqual({ kind: 'stockfish', uciElo: 1600 })
    expect(botEngine(coach(7))).toEqual({ kind: 'stockfish', uciElo: 1800 })
    expect(botEngine(coach(3))).toEqual({ kind: 'stockfish', uciElo: 1830 })
    expect(botEngine(coach(1))).toEqual({ kind: 'stockfish', uciElo: 2400 })
    expect(botEngine(coach(12))).toEqual({ kind: 'stockfish', uciElo: 2425 })
    expect(botEngine(coach(5))).toEqual({ kind: 'stockfish', uciElo: 2450 })
  })

  it('keeps Stockfish coaches inside the UCI_Elo range (1320-3190)', () => {
    for (const bot of EMPIRE_COACHES) {
      const engine = botEngine(bot)
      if (engine.kind === 'stockfish') {
        expect(engine.uciElo).toBeGreaterThanOrEqual(1320)
        expect(engine.uciElo).toBeLessThanOrEqual(3190)
      }
    }
  })
})
