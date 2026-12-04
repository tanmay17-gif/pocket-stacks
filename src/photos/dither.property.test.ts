import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { dither } from './dither'

// Feature: living-stack, Property 3: Dither output is 1-bit, deterministic and size-preserving
describe('Feature: living-stack, Property 3: Dither output is 1-bit, deterministic and size-preserving', () => {
  it('output is 1-bit black/white, same length, and deterministic', () => {
    // **Validates: Requirements 5.1, 5.2**
    const input = fc
      .tuple(fc.integer({ min: 1, max: 64 }), fc.integer({ min: 1, max: 64 }))
      .chain(([w, h]) =>
        fc
          .uint8Array({ minLength: w * h * 4, maxLength: w * h * 4 })
          .map((arr) => ({ w, h, rgba: new Uint8ClampedArray(arr) })),
      )
    fc.assert(
      fc.property(input, ({ w, h, rgba }) => {
        const a = dither(rgba, w, h)
        const b = dither(rgba, w, h)
        expect(a.length).toBe(rgba.length)
        expect(Array.from(a)).toEqual(Array.from(b))
        for (let i = 0; i < a.length; i += 4) {
          const white = a[i] === 255 && a[i + 1] === 255 && a[i + 2] === 255 && a[i + 3] === 255
          const black = a[i] === 0 && a[i + 1] === 0 && a[i + 2] === 0 && a[i + 3] === 255
          expect(white || black).toBe(true)
        }
      }),
      { numRuns: 100 },
    )
  })
})
