import { describe, it, expect, vi, beforeEach } from 'vitest'
import en from '../../../messages/en.json'
import ru from '../../../messages/ru.json'
import kz from '../../../messages/kz.json'
import ceAt0ba9b3af from './fixtures/chess-empire-prices-0ba9b3af.json'
import { applyPriceList, formatKzt, planPrice, resolvePriceList } from '../org-prices'

const headerValues: Record<string, string | null> = {}
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: (k: string) => headerValues[k] ?? null }),
}))
vi.mock('next-intl/server', () => ({ getRequestConfig: (fn: unknown) => fn }))

const N = '\u00a0'
const LOCALES = { ru, en, kz } as const
type Locale = keyof typeof LOCALES
type M = typeof ru

const KZT = {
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

const USD = {
  ru: {
    upgrade: ['$5.99/нед.', '$19/мес.', '$199/год', 'Всего $16.58/мес.'],
    paywall: ['$5.99/неделя', '$19/месяц', '$199/год', 'Всего $16.58/месяц'],
    trialTerms: '3 дня бесплатно, затем $199/год. Отмена в любое время.',
    button: 'Попробовать за $0',
  },
  en: {
    upgrade: ['$5.99/week', '$19/month', '$199/year', 'Just $16.58/month'],
    paywall: ['$5.99/week', '$19/month', '$199/year', 'Just $16.58/month'],
    trialTerms: '3-day free trial, then $199/year. Cancel anytime.',
    button: 'Try for $0',
  },
  kz: {
    upgrade: ['$5.99/апта', '$19/ай', '$199/жыл', 'Айына небәрі $16.58'],
    paywall: ['$5.99/апта', '$19/ай', '$199/жыл', 'Айына тек $16.58'],
    trialTerms: '3 күндік тегін сынақ, содан кейін $199/жыл. Кез келген уақытта бас тартуға болады.',
    button: '$0 үшін байқап көру',
  },
}

const prices = (b: Record<string, string>) => [b.weeklyPrice, b.monthlyPrice, b.yearlyPrice, b.perMonth]
const blockStrings = (m: M) =>
  [m.access.upgrade, m.onboarding.paywall, m.onboarding.paywall1, m.access.planPrice].flatMap(b =>
    Object.values(b as Record<string, unknown>).filter((v): v is string => typeof v === 'string'),
  )
const forRequest = (messages: M, slug: string | null, country: string | null | undefined) =>
  applyPriceList(messages, resolvePriceList(slug, country))

const KZ_COUNTRIES = ['KZ', 'kz', ' Kz ']
const OTHER_COUNTRIES = ['US', 'DE', 'RU', null, undefined, '', 'xx', 'KZZ', '??']

describe('formatKzt', () => {
  it('groups thousands and suffixes ₸ with non-breaking spaces', () => {
    expect(formatKzt(0)).toBe(`0${N}₸`)
    expect(formatKzt(2900)).toBe(`2${N}900${N}₸`)
    expect(formatKzt(95000)).toBe(`95${N}000${N}₸`)
    expect(formatKzt(1234567)).toBe(`1${N}234${N}567${N}₸`)
  })
})

describe('resolvePriceList', () => {
  it('chess-empire is KZT for every country', () => {
    for (const c of [...KZ_COUNTRIES, ...OTHER_COUNTRIES]) expect(resolvePriceList('chess-empire', c)).toBe('kzt')
  })

  it('chesster.io and other orgs: KZ → KZT, anything else → USD', () => {
    for (const slug of [null, '', 'some-school']) {
      for (const c of KZ_COUNTRIES) expect(resolvePriceList(slug, c)).toBe('kzt')
      for (const c of OTHER_COUNTRIES) expect(resolvePriceList(slug, c)).toBe('usd')
    }
  })
})

describe('applyPriceList', () => {
  it.each(Object.entries(LOCALES))('%s: no slug + KZ → KZT list, no $ left', (locale, messages) => {
    for (const country of KZ_COUNTRIES) {
      const out = forRequest(messages as M, null, country)
      const exp = KZT[locale as Locale]
      expect(prices(out.access.upgrade)).toEqual(exp.upgrade)
      expect(prices(out.onboarding.paywall)).toEqual(exp.paywall)
      expect(out.onboarding.paywall.trialTerms).toBe(exp.trialTerms)
      expect(out.onboarding.paywall1.button).toBe(exp.button)
      for (const v of blockStrings(out)) expect(v).not.toContain('$')
    }
  })

  it.each(Object.entries(LOCALES))('%s: no slug + any other country → USD list, no ₸ left', (locale, messages) => {
    for (const slug of [null, 'some-school']) {
      for (const country of OTHER_COUNTRIES) {
        const out = forRequest(messages as M, slug, country)
        const exp = USD[locale as Locale]
        expect(prices(out.access.upgrade)).toEqual(exp.upgrade)
        expect(prices(out.onboarding.paywall)).toEqual(exp.paywall)
        expect(out.onboarding.paywall.trialTerms).toBe(exp.trialTerms)
        expect(out.onboarding.paywall1.button).toBe(exp.button)
        for (const v of blockStrings(out)) expect(v).not.toContain('₸')
      }
    }
  })

  it.each(Object.entries(LOCALES))('%s: chess-empire + any country is byte-identical to 0ba9b3af', (locale, messages) => {
    const before = ceAt0ba9b3af[locale as Locale]
    for (const country of ['KZ', 'US', null]) {
      const out = forRequest(messages as M, 'chess-empire', country)
      expect(JSON.stringify(out.access.upgrade)).toBe(JSON.stringify(before['access.upgrade']))
      expect(JSON.stringify(out.onboarding.paywall)).toBe(JSON.stringify(before['onboarding.paywall']))
      expect(JSON.stringify(out.onboarding.paywall1)).toBe(JSON.stringify(before['onboarding.paywall1']))
    }
  })

  it.each(Object.entries(LOCALES))('%s: the old USD figures and raw tokens appear nowhere', (_, messages) => {
    for (const slug of [null, 'chess-empire', 'some-school']) {
      for (const country of [...KZ_COUNTRIES, ...OTHER_COUNTRIES]) {
        for (const v of blockStrings(forRequest(messages as M, slug, country))) {
          expect(v).not.toMatch(/5\.90|9\.90|49\.90|4\.16|\{price/)
        }
      }
    }
  })

  it.each(Object.entries(LOCALES))('%s: planPrice carries the same per-plan price as the page', (_, messages) => {
    for (const list of ['kzt', 'usd'] as const) {
      const out = applyPriceList(messages as M, list)
      for (const plan of ['weekly', 'monthly', 'yearly'] as const) {
        expect(out.access.planPrice[plan]).toBe(planPrice(plan, list))
        expect(out.access.upgrade[`${plan}Price`].startsWith(planPrice(plan, list))).toBe(true)
        expect(out.onboarding.paywall[`${plan}Price`].startsWith(planPrice(plan, list))).toBe(true)
      }
    }
  })

  it('does not mutate the input and leaves every other block untouched', () => {
    const before = JSON.stringify(ru)
    const out = applyPriceList(ru, 'kzt')
    expect(JSON.stringify(ru)).toBe(before)
    const strip = (m: M) => {
      const { upgrade: _u, planPrice: _pp, ...access } = m.access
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
    headerValues['x-vercel-ip-country'] = null
  })

  const load = async () => {
    const { default: config } = await import('../request')
    return (config as unknown as () => Promise<{ messages: M }>)()
  }

  it('ships KZT prices to the client on the chess-empire host, whatever the country', async () => {
    headerValues['x-org-slug'] = 'chess-empire'
    for (const country of ['US', null]) {
      headerValues['x-vercel-ip-country'] = country
      const { messages } = await load()
      expect(messages.access.upgrade.weeklyPrice).toBe(KZT.ru.upgrade[0])
      expect(messages.access.planPrice.monthly).toBe(`9${N}800${N}₸`)
      expect(messages.onboarding.paywall1.title).toBe('Попробуйте Chess Empire бесплатно')
      expect(Object.keys(messages).sort()).toEqual(Object.keys(ru).sort())
    }
  })

  it('chesster.io: KZT for a Kazakhstan visitor, USD otherwise', async () => {
    headerValues['x-org-slug'] = null
    headerValues['x-vercel-ip-country'] = 'KZ'
    expect((await load()).messages.access.upgrade.weeklyPrice).toBe(KZT.ru.upgrade[0])
    headerValues['x-vercel-ip-country'] = 'DE'
    expect((await load()).messages.access.upgrade.weeklyPrice).toBe('$5.99/нед.')
    headerValues['x-vercel-ip-country'] = null
    const { messages } = await load()
    expect(messages.access.upgrade.weeklyPrice).toBe('$5.99/нед.')
    expect(messages.access.planPrice.yearly).toBe('$199')
    expect(Object.keys(messages).sort()).toEqual(Object.keys(ru).sort())
  })
})
