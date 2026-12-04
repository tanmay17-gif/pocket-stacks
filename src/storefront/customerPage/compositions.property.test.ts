// Feature: living-stack, Property 4: Five themes, one content
// Validates: Requirements 6.8, 6.9
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Product, Storefront } from '../../schema/stack'
import { CANONICAL_THEME_IDS } from '../theme/themes'
import type { PhotoSource } from './ProductCard'
import { StorefrontView } from './StorefrontView'
import { ThemedRoot } from './ThemedRoot'

const NUM_RUNS = 100
const noop = () => {}

const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const textOf = (html: string) => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
/** Removes the stack chrome (.ps-stackbar block with buttons, edge taps, live region) and the stack's hidden attribute. */
const withoutStackChrome = (html: string) =>
  html
    .replace(/<div class="ps-stackbar">[\s\S]*?<\/p><\/div>/g, '')
    .replace(/(<section class="ps-category"[^>]*?) hidden=""/g, '$1')
const withoutLayoutAttrs = (html: string) => html.replace(/ data-(layout|header)="[^"]*"/g, '')

function renderPage(storefront: Storefront): string {
  const photo: PhotoSource = { kind: 'api', slug: 'my-shop' }
  return renderToStaticMarkup(
    createElement(
      ThemedRoot,
      { themeId: storefront.themeId },
      createElement(StorefrontView, { storefront, cart: [], onCartChange: noop, photo }),
    ),
  )
}

const text = (min: number, max: number) => fc.string({ minLength: min, maxLength: max })

const productArb = (id: string): fc.Arbitrary<Product> =>
  fc.record(
    {
      id: fc.constant(id),
      name: text(1, 30),
      description: text(0, 40),
      priceMinorUnits: fc.integer({ min: 0, max: 10_000_000 }),
      category: fc.constantFrom('Drinks', 'Snacks', 'Other'),
      emoji: fc.constantFrom('', '🍵', '🍪'),
      available: fc.boolean(),
    },
    { requiredKeys: ['id', 'name', 'description', 'priceMinorUnits', 'category', 'available'] },
  ) as fc.Arbitrary<Product>

const productsArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z0-9-]{1,12}$/), { minLength: 1, maxLength: 6 })
  .chain((ids) => fc.tuple(...ids.map(productArb)))

const storefrontArb = fc.record({
  shopName: text(1, 30),
  tagline: text(0, 40),
  themeId: fc.constant('modern'),
  currency: fc.constantFrom('INR', 'USD', 'EUR'),
  whatsapp: fc.constant(''),
  products: productsArb,
}) as fc.Arbitrary<Storefront>

describe('Property 4: Five themes, one content', () => {
  // Feature: living-stack, Property 4: Five themes, one content
  // Validates: Requirements 6.8, 6.9
  it('has five canonical themes', () => {
    expect(CANONICAL_THEME_IDS.length).toBe(5)
  })

  it('shows the same products, names, prices, descriptions, categories and controls in the same order under every theme', () => {
    fc.assert(
      fc.property(storefrontArb, (sf) => {
        const renders = CANONICAL_THEME_IDS.map((id) => withoutStackChrome(renderPage({ ...sf, themeId: id })))
        const [first, ...rest] = renders as [string, ...string[]]
        const pick = (h: string, re: RegExp) => h.match(re) ?? []
        const names = (h: string) => pick(h, /class="ps-card__name">[^<]*</g)
        const prices = (h: string) => pick(h, /class="ps-card__price">[^<]*</g)
        const categories = (h: string) => pick(h, /<section class="ps-category"[^>]*aria-label="[^"]*"/g)
        const controls = (h: string) => pick(h, /<button\b[^>]*>/g)
        for (const other of rest) {
          expect(names(other)).toEqual(names(first))
          expect(prices(other)).toEqual(prices(first))
          expect(categories(other)).toEqual(categories(first))
          expect(controls(other)).toEqual(controls(first))
          expect(textOf(other)).toBe(textOf(first))
          expect(withoutLayoutAttrs(other)).toBe(withoutLayoutAttrs(first))
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
