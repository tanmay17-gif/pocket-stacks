import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { CURRENT_SCHEMA_VERSION } from './migrations'
import { loadStack, ProductSchema, StorefrontSchema } from './stack'
import { CANONICAL_THEME_IDS, LEGACY_THEME_MAP, resolveCanonicalThemeId } from '../storefront/theme/themes'

const IMAGE_ID_RE = /^[A-Za-z0-9_-]{22,64}$/
const IMAGE_ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'

const validImageIdArb = fc
  .array(fc.constantFrom(...IMAGE_ID_CHARS.split('')), { minLength: 22, maxLength: 64 })
  .map((c) => c.join(''))

const baseProduct = {
  id: 'p1',
  name: 'Tea',
  description: '',
  priceMinorUnits: 100,
  category: 'Drinks',
  available: true,
}

const text = (min: number, max: number) => fc.string({ minLength: min, maxLength: max })

const productsArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z0-9-]{1,20}$/), { maxLength: 8 })
  .chain((ids) =>
    fc.tuple(
      ...ids.map((id) =>
        fc.record(
          {
            id: fc.constant(id),
            name: text(1, 40),
            description: text(0, 60),
            priceMinorUnits: fc.integer({ min: 0, max: 100_000_000 }),
            category: text(1, 30),
            imageId: validImageIdArb,
            available: fc.boolean(),
          },
          { requiredKeys: ['id', 'name', 'description', 'priceMinorUnits', 'category', 'available'] },
        ),
      ),
    ),
  )

const storefrontArb = (themeIdArb: fc.Arbitrary<string>) =>
  fc.record(
    {
      shopName: text(1, 40),
      tagline: text(0, 60),
      themeId: themeIdArb,
      currency: fc.constantFrom('INR', 'USD', 'EUR'),
      whatsapp: fc.stringMatching(/^[0-9]{0,15}$/),
      products: productsArb,
    },
    { requiredKeys: ['shopName', 'themeId', 'currency', 'whatsapp', 'products'] },
  )

const canonicalThemeArb = fc.constantFrom(...CANONICAL_THEME_IDS)
const storedThemeArb = fc.oneof(
  canonicalThemeArb,
  fc.constantFrom(...Object.keys(LEGACY_THEME_MAP)),
  fc.stringMatching(/^[a-z0-9-]{1,20}$/),
)

const stackWith = (schemaVersion: number, storefront: unknown) => ({
  schemaVersion,
  name: 'Shop',
  version: 3,
  collections: {},
  cards: [{ id: 'c0', title: 'Card', components: [] }],
  questions: [],
  storefront,
})

describe('Feature: landing-themes-photos, Property 6: Schema migration preserves data apart from themeId and schemaVersion', () => {
  /** **Validates: Requirements 6.6, 6.8, 6.9** */
  it('only themeId and schemaVersion change when migrating a stored stack', () => {
    fc.assert(
      fc.property(fc.constantFrom(1, 2), storefrontArb(storedThemeArb), (version, storefront) => {
        const input = stackWith(version, storefront)
        const original = structuredClone(input)
        const out = loadStack(input)

        expect(input).toEqual(original)
        expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
        const { themeId: outTheme, ...outRest } = out.storefront!
        const { themeId: inTheme, ...inRest } = storefront
        expect(outRest).toEqual(inRest)
        expect(outTheme).toBe(
          Object.hasOwn(LEGACY_THEME_MAP, inTheme) ? LEGACY_THEME_MAP[inTheme] : inTheme,
        )
        expect({ ...out, schemaVersion: 0, storefront: undefined }).toEqual({
          ...original,
          schemaVersion: 0,
          storefront: undefined,
        })
      }),
      { numRuns: 100 },
    )
  })

  it('migrates a v1 stack with no storefront without adding one', () => {
    const { storefront: _omit, ...v1 } = stackWith(1, undefined)
    const out = loadStack(v1)
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect('storefront' in out).toBe(false)
  })

  it('rewrites each stored legacy theme id to its canonical id', () => {
    for (const [legacy, canonical] of Object.entries(LEGACY_THEME_MAP)) {
      const sf = {
        shopName: 'S',
        themeId: legacy,
        currency: 'INR',
        whatsapp: '',
        products: [baseProduct],
      }
      const out = loadStack(stackWith(2, sf))
      expect(out.storefront!.themeId).toBe(canonical)
      expect(resolveCanonicalThemeId(out.storefront!.themeId)).toBe(canonical)
      expect(out.storefront!.products).toEqual([baseProduct])
    }
  })
})

describe('Feature: landing-themes-photos, Property 11: Product imageId schema accept/reject boundary', () => {
  /** **Validates: Requirements 6.10, 10.3** */
  it('accepts exactly the strings of 22 to 64 chars from [A-Za-z0-9_-], and accepts absence', () => {
    const anyIdArb = fc.oneof(
      validImageIdArb,
      fc.string({ maxLength: 80 }),
      fc.stringMatching(/^[A-Za-z0-9_-]{0,80}$/),
    )
    fc.assert(
      fc.property(anyIdArb, (imageId) => {
        const result = ProductSchema.safeParse({ ...baseProduct, imageId })
        expect(result.success).toBe(IMAGE_ID_RE.test(imageId))
      }),
      { numRuns: 200 },
    )
    expect(ProductSchema.safeParse(baseProduct).success).toBe(true)
  })

  it('rejects length boundaries 21 and 65 and accepts 22 and 64', () => {
    const ok = (n: number) => ProductSchema.safeParse({ ...baseProduct, imageId: 'a'.repeat(n) }).success
    expect([ok(21), ok(22), ok(64), ok(65)]).toEqual([false, true, true, false])
    expect(ProductSchema.safeParse({ ...baseProduct, imageId: 'a'.repeat(21) + '/' }).success).toBe(false)
  })
})

describe('Feature: landing-themes-photos, Property 13: Storefront round trip with imageId and canonical themes', () => {
  /** **Validates: Requirements 10.4** */
  it('parsing the JSON serialization of a valid storefront yields an equivalent storefront', () => {
    fc.assert(
      fc.property(storefrontArb(canonicalThemeArb), (storefront) => {
        const parsed = StorefrontSchema.parse(JSON.parse(JSON.stringify(storefront)))
        expect(parsed).toEqual(storefront)
      }),
      { numRuns: 100 },
    )
  })
})
