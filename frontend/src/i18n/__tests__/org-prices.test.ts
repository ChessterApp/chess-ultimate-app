import { describe, it, expect, vi, beforeEach } from 'vitest'
import en from '../../../messages/en.json'
import ru from '../../../messages/ru.json'
import kz from '../../../messages/kz.json'
import { applyOrgPrices, formatKzt } from '../org-prices'

const headerValues: Record<string, string | null> = {}
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: (k: string) => headerValues[k] ?? null }),
}))
vi.mock('next-intl/server', () => ({ getRequestConfig: (fn: unknown) => fn }))

const N = ' '
const LOCALES = { ru, en, kz } as const

const EXPECTED = {
  ru: {
    upgrade: [`2${N}900${N}₸/нед.`, `9${N}800${N}₸/мес.`, `95${N}000${N}₸/год`, `Всего 7${N}917${N}₸/мес.`],
    paywall: [`2${N}900${N}₸/неделя`, `9${N}800${N}₸/месяц`, `95${N}000${N}₸/год`, `Всего 7${N}917${N}₸/месяц`],
    trialTerms: `3 дня бесплатно, затем 95${N}000${N}₸/год. Отмена в любое время.`,
    button: `Попробовать за 0${N}₸`,
  },
  en: {
    upgrade: [`2${N}900${N}₸/week`, `9${N}800${N}₸/month`, `95${N}000${N}₸/year`, `Just 7${N}917${N}₸/month`],
    paywall: [`2${N}900${N}₸/week`, `9${N}800${N}₸/month`, `95${N}000${N}₸/year`, `Just 7${N}917${N}₸/month`],
    trialTerms: `3-day free trial, then 95${N}000${N}₸/year. Cancel anytime.`,
    button: `Try for 0${N}₸`,
  },
  kz: {
    upgrade: [`2${N}900${N}₸/апта`, `9${N}800${N}₸/ай`, `95${N}000${N}₸/жыл`, `Айына небәрі 7${N}917${N}₸`],
    paywall: [`2${N}900${N}₸/апта`, `9${N}800${N}₸/ай`, `95${N}000${N}₸/жыл`, `Айына тек 7${N}917${N}₸`],
    trialTerms: `3 күндік тегін сынақ, содан кейін 95${N}000${N}₸/жыл. Кез келген уақытта бас тартуға болады.`,
    button: `0${N}₸ үшін байқап көру`,
  },
}

const prices = (b: Record<string, string>) => [b.weeklyPrice, b.monthlyPrice, b.yearlyPrice, b.perMonth]
type M = typeof ru

describe('formatKzt', () => {
  it('groups thousands and suffixes ₸ with non-breaking spaces', () => {
    expect(formatKzt(0)).toBe(`0${N}₸`)
    expect(formatKzt(2900)).toBe(`2${N}900${N}₸`)
    expect(formatKzt(95000)).toBe(`95${N}000${N}₸`)
    expect(formatKzt(1234567)).toBe(`1${N}234${N}567${N}₸`)
  })
})

describe('applyOrgPrices', () => {
  it.each(Object.entries(LOCALES))('%s: chess-empire shows the KZT offers', (locale, messages) => {
    const out = applyOrgPrices(messages as M, 'chess-empire')
    const exp = EXPECTED[locale as keyof typeof EXPECTED]
    expect(prices(out.access.upgrade)).toEqual(exp.upgrade)
    expect(prices(out.onboarding.paywall)).toEqual(exp.paywall)
    expect(out.onboarding.paywall.trialTerms).toBe(exp.trialTerms)
    expect(out.onboarding.paywall1.button).toBe(exp.button)
  })

  it.each(Object.entries(LOCALES))('%s: no $ left in the chess-empire price blocks', (_, messages) => {
    const out = applyOrgPrices(messages as M, 'chess-empire')
    const blocks = [out.access.upgrade, out.onboarding.paywall, out.onboarding.paywall1]
    for (const block of blocks) {
      for (const v of Object.values(block)) if (typeof v === 'string') expect(v).not.toContain('$')
    }
  })

  it.each(Object.entries(LOCALES))('%s: other hosts keep the USD copy byte-identical', (_, messages) => {
    const before = JSON.stringify(messages)
    for (const slug of [null, 'some-school']) {
      const out = applyOrgPrices(messages as M, slug)
      expect(JSON.stringify(out)).toBe(before)
      expect(out.access.upgrade.weeklyPrice).toMatch(/^\$5\.90\//)
      expect(out.access.upgrade.monthlyPrice).toMatch(/^\$9\.90\//)
      expect(out.access.upgrade.yearlyPrice).toMatch(/^\$49\.90\//)
    }
    applyOrgPrices(messages as M, 'chess-empire')
    expect(JSON.stringify(messages)).toBe(before)
  })

  it('leaves every block outside the price blocks untouched', () => {
    const out = applyOrgPrices(ru, 'chess-empire')
    const strip = (m: M) => {
      const { upgrade: _u, ...access } = m.access
      const { paywall: _p, paywall1: _p1, ...onboarding } = m.onboarding
      return JSON.stringify({ ...m, access, onboarding })
    }
    expect(strip(out)).toBe(strip(ru))
  })
})

describe('i18n request config', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ name: 'Chess Empire' }) })))
    headerValues['accept-language'] = 'ru'
  })

  const load = async () => {
    const { default: config } = await import('../request')
    return (config as unknown as () => Promise<{ messages: M }>)()
  }

  it('ships KZT prices to the client on the chess-empire host', async () => {
    headerValues['x-org-slug'] = 'chess-empire'
    const { messages } = await load()
    expect(messages.access.upgrade.weeklyPrice).toBe(EXPECTED.ru.upgrade[0])
    expect(messages.onboarding.paywall1.title).toBe('Попробуйте Chess Empire бесплатно')
    expect(Object.keys(messages).sort()).toEqual(Object.keys(ru).sort())
  })

  it('keeps USD prices on chesster.io', async () => {
    headerValues['x-org-slug'] = null
    const { messages } = await load()
    expect(messages.access.upgrade.weeklyPrice).toBe('$5.90/нед.')
    expect(Object.keys(messages).sort()).toEqual(Object.keys(ru).sort())
  })
})
