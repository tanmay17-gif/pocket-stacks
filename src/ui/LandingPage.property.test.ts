// Property tests for the Build_Box and example chips.
import fc from 'fast-check'
import { describe, it } from 'vitest'
import { EXAMPLE_CHIPS, fillFromChip, isBuildBoxBlank } from './LandingPage'

const WS = [' ', '\t', '\n', '\r', '\u00a0', '\u2003', '\u3000']

describe('Landing_Page properties', () => {
  // Feature: landing-themes-photos, Property 2: Example-chip send is a no-op fill
  // **Validates: Requirements 1.7**
  it('Property 2: tapping a chip sets the Build_Box to exactly the chip text', () => {
    fc.assert(
      fc.property(fc.constantFrom(...EXAMPLE_CHIPS), fc.string(), (chip, prior) => {
        return fillFromChip(prior, chip) === chip
      }),
      { numRuns: 100 },
    )
  })

  // Feature: landing-themes-photos, Property 3: Build_Box send-button enablement matches non-blank content
  // **Validates: Requirements 1.18**
  it('Property 3: send is disabled iff the content is empty or whitespace only', () => {
    const whitespaceOnly = fc.array(fc.constantFrom(...WS)).map((a) => a.join(''))
    fc.assert(
      fc.property(fc.oneof(fc.string(), whitespaceOnly), (s) => {
        const expectedBlank = s.length === 0 || [...s].every((c) => /\s/.test(c))
        return isBuildBoxBlank(s) === expectedBlank
      }),
      { numRuns: 200 },
    )
  })
})
