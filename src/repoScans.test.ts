/// <reference types="node" />
// Repository scans (REQ-17.4, 17.6, 17.8, 17.9, 18.1, 18.2, 18.3, 18.9, 18.12, 18.13).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CANONICAL_THEME_IDS, THEME_REGISTRY } from './storefront/theme/themes'

const root = resolve(process.cwd())
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git'])
const TEXT_EXT = /\.(ts|tsx|js|mjs|cjs|json|md|html|css|svg|yaml|yml|hook|kiro|txt|toml|env|example|gitignore|oxlintrc)$|^(LICENSE|\.gitignore|\.env.*)$/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
function walkAll(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walkAll(p, out)
    else out.push(p)
  }
  return out
}
const rel = (f: string) => relative(root, f)
const repoFiles = walk(root)
const isText = (f: string) => TEXT_EXT.test(f.split('/').pop() ?? '')

describe('retired product name scan (REQ-18.9, 18.12)', () => {
  // Built from parts so this file never contains the name.
  const retired = ['Hyper', 'Card'].join('')
  const re = new RegExp(retired.split('').join('\\s*'), 'i')
  it('appears in no file name or text file outside node_modules, dist and .git', () => {
    const hits = repoFiles
      .filter((f) => re.test(rel(f)) || (isText(f) && re.test(readFileSync(f, 'utf8'))))
      .map(rel)
    expect(hits).toEqual([])
  })
})

describe('no remote address in assets (REQ-17.4, 17.6, 17.8)', () => {
  const allowedHost = /^https?:\/\/(wa\.me|localhost|127\.0\.0\.1)(\/|:|$)/
  const patterns: RegExp[] = [
    /\bsrc\s*=\s*["']?(https?:\/\/[^"'\s>)]+)/gi,
    /<link\b[^>]*\brel\s*=\s*["']?stylesheet[^>]*\bhref\s*=\s*["']?(https?:\/\/[^"'\s>)]+)/gi,
    /<link\b[^>]*\bhref\s*=\s*["']?(https?:\/\/[^"'\s>)]+)[^>]*\brel\s*=\s*["']?stylesheet/gi,
    /\burl\(\s*["']?(https?:\/\/[^"'\s)]+)/gi,
    /@import\s+(?:url\(\s*)?["']?(https?:\/\/[^"'\s)]+)/gi,
  ]
  const targets = [
    ...walk(join(root, 'src')).filter((f) => /\.(ts|tsx|css|html|svg)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f)),
    ...walk(join(root, 'public')),
    join(root, 'index.html'),
    ...(existsSync(join(root, 'dist')) ? walkAll(join(root, 'dist')).filter((f) => /\.(css|html)$/.test(f)) : []),
  ].filter((f) => existsSync(f) && isText(f))
  const apiHost = (u: string) => /^https?:\/\/[^/]*\.amazonaws\.com(\/|$)/.test(u)
  it('finds no http(s) address in src=, stylesheet href=, url( or @import', () => {
    const hits: string[] = []
    for (const f of targets) {
      const text = readFileSync(f, 'utf8')
      for (const p of patterns) {
        for (const m of text.matchAll(new RegExp(p.source, p.flags))) {
          const url = m[1]
          if (!allowedHost.test(url) && !apiHost(url)) hits.push(`${rel(f)}: ${url}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})

describe('CREDITS covers every theme font (REQ-17.9)', () => {
  const credits = readFileSync(join(root, 'CREDITS.md'), 'utf8')
  const rows = credits.split('\n').filter((l) => l.trim().startsWith('|'))
  const families = [...new Set(CANONICAL_THEME_IDS.flatMap((id) => THEME_REGISTRY[id].fontFamilies))]
  it('has a row for each Theme_Registry font family', () => {
    expect(families.length).toBeGreaterThan(0)
    const missing = families.filter((fam) => !rows.some((r) => r.toLowerCase().includes(fam.toLowerCase())))
    expect(missing).toEqual([])
  })
  it('records an open licence on each font row', () => {
    for (const fam of families) {
      const row = rows.find((r) => r.toLowerCase().includes(fam.toLowerCase()))!
      expect(row).toMatch(/SIL Open Font License|OFL|Apache|MIT/)
    }
  })
})

describe('steering content (REQ-18.1, 18.2, 18.3)', () => {
  const steering = (n: string) => readFileSync(join(root, '.kiro/steering', n), 'utf8')
  const patternOf = (text: string): string => text.match(/fileMatchPattern:\s*(\[[^\]]*\]|.+)/)?.[1] ?? ''
  it('retro-style.md scopes to Classic and the builder identity', () => {
    const t = steering('retro-style.md')
    expect(t).toMatch(/Classic/)
    for (const w of ['app shell', 'landing page', 'SHOP editor', 'sheets', 'bottom bar', 'More menu']) {
      expect(t.toLowerCase()).toContain(w.toLowerCase())
    }
    expect(t).toMatch(/not bound by the retro palette/)
  })
  it('retro-style.md fileMatchPattern lists landing, bottom bar, More menu and Classic definition', () => {
    const p = patternOf(steering('retro-style.md'))
    expect(p).toContain('src/landing/**')
    expect(p).toContain('src/storefront/theme/themes.ts')
    expect(p).toMatch(/src\/ui\/(\*\*|BottomBar)/)
  })
  it('storefront-themes.md exists with the required topics', () => {
    const t = steering('storefront-themes.md')
    for (const id of CANONICAL_THEME_IDS) expect(t).toContain(`\`${id}\``)
    for (const w of ['CSS variable', 'Layout', 'Header', 'WCAG AA', '44 px', 'prefers-reduced-motion', 'Legacy', 'fallback']) {
      expect(t.toLowerCase()).toContain(w.toLowerCase())
    }
    expect(patternOf(t)).toContain('src/storefront/theme/**')
  })
})

describe('version control and assets (REQ-17.6, 18.13)', () => {
  it('.gitignore does not ignore .kiro', () => {
    const lines = readFileSync(join(root, '.gitignore'), 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'))
    expect(lines.filter((l) => /^\/?\.kiro(\/|\*|$)/.test(l))).toEqual([])
  })
  it('the landing-themes-photos spec folder exists', () => {
    expect(existsSync(join(root, '.kiro/specs/landing-themes-photos/requirements.md'))).toBe(true)
  })
  it('contains no stock photo or raster image file outside node_modules, dist and .git', () => {
    const raster = repoFiles.filter((f) => /\.(jpe?g|png|webp|gif|avif|bmp|tiff?)$/i.test(f)).map(rel)
    expect(raster).toEqual([])
  })
})
