import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'fs'
import { dirname, join, resolve } from 'path'

/**
 * Everything statically reachable from the root layout ships on every route.
 * Heavy engine code (onnxruntime ~146 KB gz, Stockfish/Maia singletons + move
 * tables) must only be reached through dynamic import().
 */

const SRC = resolve(__dirname, '../..')
const EXTS = ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js']
// Static `import … from 'x'`, `import 'x'`, `export … from 'x'` — not `import type`, not import().
const STATIC_IMPORT = /^\s*(?:import|export)\s+(type\s+)?(?:[^;'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm

function resolveLocal(spec: string, from: string): string | null {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : resolve(dirname(from), spec)
  if (existsSync(base) && statSync(base).isFile()) return base
  for (const ext of EXTS) if (existsSync(base + ext)) return base + ext
  return null
}

function staticGraph(entry: string) {
  const files = new Set<string>()
  const packages = new Set<string>()
  const stack = [entry]
  while (stack.length) {
    const file = stack.pop()!
    if (files.has(file)) continue
    files.add(file)
    if (!/\.(t|j)sx?$/.test(file)) continue
    for (const m of readFileSync(file, 'utf-8').matchAll(STATIC_IMPORT)) {
      if (m[1]) continue
      const spec = m[2]
      if (spec.startsWith('.') || spec.startsWith('@/')) {
        const next = resolveLocal(spec, file)
        if (next) stack.push(next)
      } else {
        packages.add(spec)
      }
    }
  }
  return { files, packages }
}

describe('root layout static import graph', () => {
  const { files, packages } = staticGraph(join(SRC, 'app/layout.tsx'))
  const rel = [...files].map(f => f.slice(SRC.length + 1))

  it('walks the shell (sanity)', () => {
    expect(rel).toContain('components/ClientShell.tsx')
    expect(rel).toContain('components/ui/DesktopSidebar.tsx')
  })

  it('has no static onnxruntime import', () => {
    expect([...packages].filter(p => p.startsWith('onnxruntime'))).toEqual([])
  })

  it('does not statically reach the engine singletons or Maia', () => {
    const heavy = rel.filter(f =>
      /^lib\/engine\/(maiaSingleton|stockfishSingleton)\.ts$|^lib\/maia\/|^stockfish\//.test(f),
    )
    expect(heavy).toEqual([])
  })

  it('maia.ts itself does not import onnxruntime on the main thread', () => {
    const src = readFileSync(join(SRC, 'lib/maia/maia.ts'), 'utf-8')
    expect(src).not.toMatch(/^\s*import\s+(?!type\b)[^;]*['"]onnxruntime-web['"]/m)
  })
})
