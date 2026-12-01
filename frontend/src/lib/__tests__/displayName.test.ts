import { describe, it, expect } from 'vitest'
import { getDisplayName } from '../displayName'

const FALLBACK = 'Chess player'
const full = {
  firstName: 'Aida',
  fullName: 'Aida Nur',
  username: 'aida_n',
  primaryEmailAddress: { emailAddress: 'aida.mail@example.com' },
}

describe('getDisplayName', () => {
  it('prefers the Clerk first name', () => {
    expect(getDisplayName(full, FALLBACK, 'Profile Name')).toBe('Aida')
  })

  it('falls back in order: fullName → username → profile name → email local part', () => {
    expect(getDisplayName({ ...full, firstName: null }, FALLBACK, 'Profile Name')).toBe('Aida Nur')
    expect(getDisplayName({ ...full, firstName: '', fullName: null }, FALLBACK, 'Profile Name')).toBe('aida_n')
    expect(getDisplayName({ ...full, firstName: null, fullName: null, username: null }, FALLBACK, 'Profile Name')).toBe('Profile Name')
    expect(getDisplayName({ ...full, firstName: null, fullName: null, username: null }, FALLBACK)).toBe('aida.mail')
  })

  it('ignores whitespace-only values', () => {
    expect(getDisplayName({ firstName: '  ', fullName: ' Aida Nur ' }, FALLBACK)).toBe('Aida Nur')
  })

  it('returns the (translated) fallback when nothing is known', () => {
    expect(getDisplayName({ firstName: null, primaryEmailAddress: null }, FALLBACK)).toBe(FALLBACK)
    expect(getDisplayName(null, FALLBACK)).toBe(FALLBACK)
    expect(getDisplayName(undefined, FALLBACK, '')).toBe(FALLBACK)
  })
})
