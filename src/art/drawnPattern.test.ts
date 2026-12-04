// Unit tests for Drawn_Pattern (tasks 1.7, 9.3).
// Requirements: 3.7
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PATTERN_SIZE,
  FALLBACK_INITIAL,
  MAX_PATTERN_SIZE,
  MIN_PATTERN_SIZE,
  drawnPattern,
} from './drawnPattern'

describe('drawnPattern', () => {
  it('gives the same spec for the same seed and size', () => {
    expect(drawnPattern('Mira Bakery', 48)).toEqual(drawnPattern('Mira Bakery', 48))
    expect(drawnPattern('Chai', 64)).toEqual(drawnPattern('Chai', 64))
  })

  it('gives different specs for different seeds', () => {
    const seeds = Array.from({ length: 30 }, (_, i) => `Shop ${i}`)
    const specs = seeds.map((s) => drawnPattern(s))
    expect(new Set(specs.map((p) => JSON.stringify(p.cells))).size).toBe(30)
    expect(new Set(specs.map((p) => p.angle)).size).toBeGreaterThan(3)
    expect(drawnPattern('Mira Bakery')).not.toEqual(drawnPattern('Chai'))
  })

  it('draws the first character of the name as the initial', () => {
    expect(drawnPattern('mira bakery').initial).toBe('M')
    expect(drawnPattern('  chai').initial).toBe('C')
    expect(drawnPattern('7 Seas').initial).toBe('7')
    expect(drawnPattern('!!').initial).toBe(FALLBACK_INITIAL)
    expect(drawnPattern('').initial).toBe(FALLBACK_INITIAL)
    // Different initials give different art even on the same grid.
    expect(drawnPattern('A').cells).not.toEqual(drawnPattern('B').cells)
  })

  it('keeps cells inside the grid, in row-major order, without duplicates', () => {
    const spec = drawnPattern('Bounds check', 50)
    expect(spec.cells.length).toBeGreaterThan(0)
    let prev = -1
    for (const { x, y } of spec.cells) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(spec.size)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThan(spec.size)
      const at = y * spec.size + x
      expect(at).toBeGreaterThan(prev)
      prev = at
    }
  })

  it('leaves a knockout ring of paper around the initial', () => {
    const spec = drawnPattern('T', 56)
    const ink = new Set(spec.cells.map((c) => `${c.x},${c.y}`))
    // Letter T: scale 5, glyph 25x35 centred at x 15..39, y 10..44. Top-left
    // corner of the glyph box is paper in the glyph, and its outline is empty.
    expect(ink.has('14,9')).toBe(false)
    expect(ink.has('20,10')).toBe(true)
  })

  it('uses the default size and clamps out-of-range sizes', () => {
    expect(drawnPattern('a').size).toBe(DEFAULT_PATTERN_SIZE)
    expect(drawnPattern('a', 1).size).toBe(MIN_PATTERN_SIZE)
    expect(drawnPattern('a', 999).size).toBe(MAX_PATTERN_SIZE)
    expect(drawnPattern('a', Number.NaN).size).toBe(DEFAULT_PATTERN_SIZE)
  })
})
