import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { StorefrontSchema } from './stack'

// Feature: live-storefront, Property 7: Storefront schema round trip
// **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 3.1, 3.2**

// Emoji up to 16 UTF-16 units (8 pieces of at most 2 units each).
const emojiArb = fc
  .array(fc.constantFrom('🍰', '☕', 'a', 'é', '🇮🇳'.slice(0, 2)), { maxLength: 8 })
  .map((parts) => parts.join(''))
  .filter((s) => s.length <= 16)

// Valid Image_Id: 22-64 chars of [A-Za-z0-9_-].
const imageIdArb = fc.stringMatching(/^[A-Za-z0-9_-]{22,64}$/)

const text = (min: number, max: number) =>
  fc.string({ minLength: min, maxLength: max })

const productArb = (id: string) =>
  fc.record(
    {
      id: fc.constant(id),
      name: text(1, 60),
      description: text(0, 80),
      priceMinorUnits: fc.integer({ min: 0, max: 100_000_000 }),
      category: text(1, 40),
      emoji: emojiArb,
      available: fc.boolean(),
    },
    { requiredKeys: ['id', 'name', 'description', 'priceMinorUnits', 'category', 'available'] },
  )

const productsArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z0-9-]{1,20}$/), { maxLength: 50 })
  .chain((ids) => fc.tuple(...ids.map(productArb)))

const storefrontArb = fc.record(
  {
    shopName: text(1, 60),
    tagline: text(0, 100),
    themeId: fc.stringMatching(/^[a-z0-9-]{1,20}$/),
    currency: fc.constantFrom('INR', 'USD', 'EUR'),
    whatsapp: fc.stringMatching(/^[0-9]{0,15}$/),
    products: productsArb,
    coverImageId: imageIdArb,
  },
  { requiredKeys: ['shopName', 'themeId', 'currency', 'whatsapp', 'products'] },
)

describe('Property 7: Storefront schema round trip', () => {
  it('parsing the JSON serialization of a valid storefront deep-equals the original', () => {
    fc.assert(
      fc.property(storefrontArb, (storefront) => {
        const parsed = StorefrontSchema.parse(JSON.parse(JSON.stringify(storefront)))
        expect(parsed).toEqual(storefront)
      }),
      { numRuns: 150 },
    )
  })
})
