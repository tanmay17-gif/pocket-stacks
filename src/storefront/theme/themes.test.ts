/// <reference types="node" />
// Theme_Registry exhaustive checks (REQ-4.1-4.6, 4.10-4.12, 5.1-5.4, 5.8, 17.2, 17.3).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CANONICAL_THEME_IDS, THEME_REGISTRY, THEME_VAR_NAMES, type ThemeDefinition, type ThemeLayout } from './themes'

const themes: ThemeDefinition[] = CANONICAL_THEME_IDS.map((id) => THEME_REGISTRY[id])

function channel(c: number): number {
  const v = c / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`not a 6-digit hex colour: ${hex}`)
  const n = parseInt(m[1] as string, 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe('contrast calculator', () => {
  it('matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThan(4.5)
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5)
  })
})

describe('Theme_Registry', () => {
  it('has the five ids and display names', () => {
    expect(Object.keys(THEME_REGISTRY).sort()).toEqual(['cafe', 'classic', 'dark', 'modern', 'street'])
    expect(themes.map((t) => t.displayName)).toEqual(['Classic 1-bit', 'Modern Clean', 'Warm Café', 'Bold Street', 'Dark Pro'])
  })

  it('gives every theme exactly the same variable names', () => {
    for (const t of themes) {
      expect(Object.keys(t.vars).sort()).toEqual([...THEME_VAR_NAMES].sort())
      for (const name of THEME_VAR_NAMES) expect(t.vars[name]).toBeTruthy()
    }
  })

  it('gives every theme a layout from the ThemeLayout set and at least three header styles', () => {
    const allowed: ThemeLayout[] = ['grid', 'list', 'stack', 'editorial', 'menu', 'poster', 'filmstrip']
    for (const t of themes) expect(allowed, `${t.id} layout`).toContain(t.layout)
    expect(new Set(themes.map((t) => t.headerStyle)).size).toBeGreaterThanOrEqual(3)
  })

  it('has five distinct primary colours', () => {
    expect(new Set(themes.map((t) => t.vars['--ps-color-primary'].toLowerCase())).size).toBe(5)
  })

  it('Classic uses the retro-style literals', () => {
    const v = THEME_REGISTRY.classic.vars
    expect(v['--ps-color-bg']).toBe('#ffffff')
    expect(v['--ps-color-text']).toBe('#000000')
    expect(v['--ps-color-primary']).toBe('#000000')
    expect(v['--ps-color-border']).toBe('#000000')
    expect(v['--ps-border-width']).toBe('2px')
    expect(v['--ps-radius-md']).toBe('0')
    expect(v['--ps-shadow-card']).toBe('3px 3px 0 #000000')
    expect(v['--ps-shadow-card']).not.toMatch(/blur|rgba/)
    expect(v['--ps-font-heading']).toContain('Silkscreen')
  })

  it('keeps durations at or below 300 ms', () => {
    for (const t of themes) {
      for (const name of ['--ps-dur-fast', '--ps-dur-base'] as const) {
        const m = /^(\d+)ms$/.exec(t.vars[name])
        expect(m, `${t.id} ${name}`).not.toBeNull()
        expect(Number(m?.[1])).toBeLessThanOrEqual(300)
      }
    }
  })

  it('lists font files as lazy loaders and declares families', () => {
    for (const t of themes) {
      expect(t.fontFiles.length).toBeGreaterThan(0)
      for (const load of t.fontFiles) expect(typeof load).toBe('function')
      expect(t.fontFamilies.length).toBeGreaterThan(0)
    }
  })
})

describe('WCAG contrast of required pairs', () => {
  for (const t of themes) {
    const v = t.vars
    const pairs: [string, string, string, number][] = [
      ['text on bg', v['--ps-color-text'], v['--ps-color-bg'], 4.5],
      ['text on surface', v['--ps-color-text'], v['--ps-color-surface'], 4.5],
      ['muted on surface', v['--ps-color-text-muted'], v['--ps-color-surface'], 4.5],
      ['muted on bg', v['--ps-color-text-muted'], v['--ps-color-bg'], 4.5],
      ['on-primary on primary', v['--ps-color-on-primary'], v['--ps-color-primary'], 4.5],
      ['border on surface', v['--ps-color-border'], v['--ps-color-surface'], 3],
      ['border on bg', v['--ps-color-border'], v['--ps-color-bg'], 3],
      ['focus outline (primary) on surface', v['--ps-color-primary'], v['--ps-color-surface'], 3],
      ['focus outline (primary) on bg', v['--ps-color-primary'], v['--ps-color-bg'], 3],
      ['hero text', v['--ps-hero-text'], v['--ps-hero-bg'], 4.5],
      ['hero button', v['--ps-hero-on-accent'], v['--ps-hero-accent'], 4.5],
      ['large heading text on bg', v['--ps-color-text'], v['--ps-color-bg'], 3],
    ]
    it(`${t.id} meets every required ratio`, () => {
      for (const [label, fg, bg, min] of pairs) {
        expect(contrastRatio(fg, bg), `${t.id}: ${label}`).toBeGreaterThanOrEqual(min)
      }
    })
  }
})

describe('fonts: credits and origin', () => {
  const credits = readFileSync(resolve(process.cwd(), 'CREDITS.md'), 'utf8')
  const rows = credits.split('\n').filter((l) => l.startsWith('|'))
  it('has a CREDITS row for every font family used', () => {
    const families = new Set(themes.flatMap((t) => t.fontFamilies))
    const missing = [...families].filter((f) => !rows.some((r) => r.toLowerCase().includes(f.toLowerCase())))
    expect(missing).toEqual([])
  })

  it('uses no non-local font origin and only fontsource latin css', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/storefront/theme/themes.ts'), 'utf8')
    expect(src).not.toMatch(/https?:\/\/|\/\/fonts\.|@import\s+url|googleapis|gstatic/i)
    const specs = [...src.matchAll(/import\('([^']+)'\)/g)].map((m) => m[1] as string)
    expect(specs.length).toBeGreaterThan(0)
    for (const s of specs) expect(s).toMatch(/^@fontsource\/[a-z-]+\/latin-(400|700)\.css$/)
  })

  it('declares every family in the vars font stacks', () => {
    for (const t of themes) {
      const stack = t.vars['--ps-font-body'] + t.vars['--ps-font-heading']
      for (const f of t.fontFamilies) expect(stack).toContain(f)
    }
  })
})
