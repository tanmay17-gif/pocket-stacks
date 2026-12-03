import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CANONICAL_THEME_IDS,
  THEME_REGISTRY,
  resolveCanonicalThemeId,
  resolveTheme,
} from './themes'

const ADVERSARIAL = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', '']

const themeKeyArb = fc.oneof(fc.string(), fc.constantFrom(...ADVERSARIAL))

describe('Feature: landing-themes-photos, Property 1: Theme resolution is total', () => {
  it('maps any string to one of the five canonical ids and its registry definition', () => {
    // **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**
    fc.assert(
      fc.property(themeKeyArb, (key) => {
        const id = resolveCanonicalThemeId(key)
        expect(CANONICAL_THEME_IDS).toContain(id)
        const def = resolveTheme(key)
        expect(def).toBe(THEME_REGISTRY[id])
        expect(def.id).toBe(id)
      }),
      { numRuns: 200 },
    )
  })

  it('resolves adversarial keys to a canonical theme', () => {
    for (const key of ADVERSARIAL) {
      expect(CANONICAL_THEME_IDS).toContain(resolveCanonicalThemeId(key))
    }
  })

  it('keeps canonical ids unchanged', () => {
    for (const id of CANONICAL_THEME_IDS) expect(resolveCanonicalThemeId(id)).toBe(id)
  })

  it('maps the three legacy ids', () => {
    expect(resolveCanonicalThemeId('default')).toBe('modern')
    expect(resolveCanonicalThemeId('warm')).toBe('cafe')
    expect(resolveCanonicalThemeId('dark')).toBe('dark')
  })
})
