import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { EXAMPLE_STACK } from '../../infra/promptFormat'
import { StackSchema, type Product, type Stack } from '../schema/stack'
import { CANONICAL_THEME_IDS } from '../storefront/theme/themes'
import { sanitizeCreatedStack, sanitizePatches } from './sanitize'
import type { PatchWithInverse } from './validate'

const RUNS = { numRuns: 100 }
const LEGACY = ['default', 'warm', 'dark', 'minimal', 'bold', 'fresh']

const product = (id: string, imageId?: string): Product => ({
  id, name: id, description: '', priceMinorUnits: 100, category: 'c', available: true, ...(imageId ? { imageId } : {}),
})
const stackWith = (themeId: string, products: Product[]): Stack =>
  StackSchema.parse({ ...EXAMPLE_STACK, storefront: { ...EXAMPLE_STACK.storefront, themeId, products } })
const setSf = (storefront: Stack['storefront'], previous: Stack['storefront']): PatchWithInverse =>
  ({ type: 'setStorefront', storefront, previous, inverse: { type: 'setStorefront', storefront: previous, previous: storefront } }) as PatchWithInverse

const themeIdArb = fc.oneof(
  fc.string({ minLength: 1, maxLength: 30 }),
  fc.constantFrom(...LEGACY),
  fc.constantFrom(...CANONICAL_THEME_IDS),
  fc.constantFrom('__proto__', 'constructor', 'toString'),
)
const canonicalArb = fc.constantFrom(...CANONICAL_THEME_IDS)

// Feature: landing-themes-photos, Property 7: AI theme sanitising always yields a canonical id, and theme-only edits round-trip under Undo
describe('Feature: landing-themes-photos, Property 7', () => {
  it('sanitised themeId is always canonical (created stack)', () => {
    // **Validates: Requirements 8.3, 8.4, 8.5, 8.10**
    fc.assert(
      fc.property(themeIdArb, (themeId) => {
        const out = sanitizeCreatedStack(stackWith(themeId, [product('a')]), 'x')
        expect(CANONICAL_THEME_IDS).toContain(out.storefront!.themeId)
      }),
      RUNS,
    )
  })

  it('sanitised themeId is always canonical in patch storefront, previous and inverse', () => {
    // **Validates: Requirements 8.3, 8.4, 8.5, 8.10**
    fc.assert(
      fc.property(themeIdArb, themeIdArb, (a, b) => {
        const stack = stackWith(a, [product('a')])
        const next = { ...stack.storefront!, themeId: b }
        const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'x', stack })
        if (out!.type !== 'setStorefront' || out!.inverse.type !== 'setStorefront') throw new Error('shape')
        for (const sf of [out.storefront, out.previous, out.inverse.storefront, out.inverse.previous]) {
          expect(CANONICAL_THEME_IDS).toContain(sf!.themeId)
        }
      }),
      RUNS,
    )
  })

  it('a theme-only patch changes only themeId and Undo restores the canonical form of A', () => {
    // **Validates: Requirements 8.3, 8.6, 8.10**
    fc.assert(
      fc.property(canonicalArb, canonicalArb, fc.constantFrom(...LEGACY, ...CANONICAL_THEME_IDS), (a, b, aRaw) => {
        for (const start of [a, aRaw]) {
          const stack = stackWith(start, [product('a')])
          const canonicalA = sanitizeCreatedStack(stack, 'x').storefront!.themeId
          const next = { ...stack.storefront!, themeId: b }
          const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'x', stack })
          if (out!.type !== 'setStorefront' || out!.inverse.type !== 'setStorefront') throw new Error('shape')
          expect(out.storefront!.themeId).toBe(b)
          expect({ ...out.storefront!, themeId: 'x' }).toEqual({ ...sanitizeCreatedStack(stack, 'x').storefront!, themeId: 'x' })
          expect(out.inverse.storefront!.themeId).toBe(canonicalA)
          expect(out.inverse.storefront).toEqual({ ...out.previous!, themeId: canonicalA })
        }
      }),
      RUNS,
    )
  })
})

// Feature: landing-themes-photos, Property 8: AI output never overrides an existing product's imageId
describe('Feature: landing-themes-photos, Property 8', () => {
  const imageIdArb = fc.option(fc.stringMatching(/^[A-Za-z0-9_-]{22}$/), { nil: undefined })
  const idsArb = fc.uniqueArray(fc.constantFrom('p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'), { minLength: 1, maxLength: 8 })

  it('each surviving product id keeps exactly its pre-response imageId (or absence)', () => {
    // **Validates: Requirements 8.8**
    fc.assert(
      fc.property(
        idsArb.chain((ids) => fc.tuple(fc.constant(ids), fc.array(imageIdArb, { minLength: ids.length, maxLength: ids.length }))),
        idsArb.chain((ids) => fc.tuple(fc.constant(ids), fc.array(imageIdArb, { minLength: ids.length, maxLength: ids.length }))),
        ([curIds, curImgs], [aiIds, aiImgs]) => {
          const current = curIds.map((id, i) => product(id, curImgs[i]))
          const ai = aiIds.map((id, i) => product(id, aiImgs[i]))
          const stack = stackWith('modern', current)
          const before = new Map(current.map((p) => [p.id, p.imageId]))
          const next = { ...stack.storefront!, products: ai }
          const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'x', stack })
          if (out!.type !== 'setStorefront') throw new Error('shape')
          for (const p of out.storefront!.products) expect(p.imageId).toBe(before.get(p.id))
          const created = sanitizeCreatedStack(stackWith('modern', ai), 'x')
          for (const p of created.storefront!.products) expect(p).not.toHaveProperty('imageId')
        },
      ),
      RUNS,
    )
  })
})
