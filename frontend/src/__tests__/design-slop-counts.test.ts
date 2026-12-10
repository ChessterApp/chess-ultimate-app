import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

// Guards the appllama audit rules (items 13/14/16): one purple accent (+ semantic green/red),
// no bg-gradient-* in chrome, no arbitrary rounded-[…] radii. See scripts/slop-counts.mjs.
describe('design slop counts', () => {
  it('meets the accent / gradient / radius targets', () => {
    const out = execFileSync('node', [join(__dirname, '../../scripts/slop-counts.mjs'), '--check'], {
      encoding: 'utf8',
    })
    expect(out).toMatch(/Accent hue families in chrome: 3 \(/)
    expect(out).toContain('bg-gradient-* outside allowlist: 0')
    expect(out).toContain('Arbitrary rounded-[…] values: 0')
    expect(out).toContain('Targets (purple+green+red / 0 / 0): MET')
  })
})
