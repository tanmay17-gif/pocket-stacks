import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { flip, type FlipDirection } from './flipController'

// Feature: living-stack, Property 1: Flip stays in range and inverts
// **Validates: Requirements 1.3, 1.4, 6.3, 7.5**
describe('Flip_Controller properties', () => {
  const dir = fc.constantFrom<FlipDirection>('next', 'prev')
  const opposite = (d: FlipDirection): FlipDirection => (d === 'next' ? 'prev' : 'next')

  it('Feature: living-stack, Property 1: Flip stays in range and inverts', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }),
        fc.nat(1000),
        fc.array(dir, { maxLength: 200 }),
        dir,
        (size, startRaw, seq, d) => {
          const start = startRaw % size
          let idx = start
          for (const step of seq) {
            idx = flip(idx, size, step)
            expect(Number.isInteger(idx)).toBe(true)
            expect(idx).toBeGreaterThanOrEqual(0)
            expect(idx).toBeLessThanOrEqual(size - 1)
          }
          // Inversion from any in-range index.
          expect(flip(flip(start, size, d), size, opposite(d))).toBe(start)
        },
      ),
      { numRuns: 200 },
    )
  })
})
