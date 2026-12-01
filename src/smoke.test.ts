import { describe, expect, it } from 'vitest'
import fc from 'fast-check'

describe('toolchain', () => {
  it('runs property-based tests', () => {
    fc.assert(fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a))
    expect(true).toBe(true)
  })
})
