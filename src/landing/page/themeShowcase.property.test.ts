// Feature: landing-alerts-remix, Property 6: Theme showcase content invariance
// **Validates: Requirements 5.11**
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Storefront } from '../../schema/stack'
import { StorefrontView } from '../../storefront/customerPage/StorefrontView'
import { ThemedRoot } from '../../storefront/customerPage/ThemedRoot'
import { formatMinorUnits } from '../../storefront/customerPage/formatMoney'
import { CANONICAL_THEME_IDS } from '../../storefront/theme/themes'
import ThemeShowcase, { type ThemeShowcaseProps } from './ThemeShowcase'

const NO_PHOTO = { kind: 'local', resolve: () => undefined } as const
const noop = () => {}

/** Plain words only, so HTML escaping never changes the text being compared. */
const word = fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{3,11}$/)
const text = fc.array(word, { minLength: 1, maxLength: 3 }).map((w) => w.join(' '))

const demoArb: fc.Arbitrary<Storefront> = fc
  .record({
    shopName: text,
    tagline: text,
    products: fc.array(fc.record({ name: text, price: fc.integer({ min: 0, max: 99999 }) }), {
      minLength: 1,
      maxLength: 6,
    }),
  })
  .map(({ shopName, tagline, products }) => ({
    shopName,
    tagline,
    themeId: 'modern',
    currency: 'USD',
    whatsapp: '',
    products: products.map((p, i) => ({
      id: `p${i}`,
      name: p.name,
      description: '',
      priceMinorUnits: p.price,
      category: 'Menu',
      available: true,
    })),
  }))

/** The demo region exactly as ThemeShowcase draws it for a chosen Theme. */
function demoFor(storefront: Storefront, themeId: string): string {
  return renderToStaticMarkup(
    createElement(
      ThemedRoot,
      { themeId },
      createElement(
        'div',
        { className: 'ps-page' },
        createElement(StorefrontView, {
          storefront: { ...storefront, themeId },
          cart: [],
          onCartChange: noop,
          photo: NO_PHOTO,
          embedded: true,
        }),
      ),
    ),
  )
}

/**
 * Layout_Id stack chrome (.ps-stackbar: buttons, edge taps, live region) is excluded from content
 * comparisons, as in customerPage.property.test.ts. All real content stays.
 */
const withoutStackChrome = (html: string) =>
  html
    .replace(/<div class="ps-stackbar">[\s\S]*?<\/p><\/div>/g, '')
    .replace(/(<section class="ps-category"[^>]*?) hidden=""/g, '$1')

/** Visible text only: stack chrome, tags, style blocks and attribute values are dropped. */
function visibleText(html: string): string {
  return withoutStackChrome(html)
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

describe('Feature: landing-alerts-remix, Property 6: Theme showcase content invariance', () => {
  it('shows the same demo text, Products and prices for all five Themes', () => {
    fc.assert(
      fc.property(demoArb, (demo) => {
        const showcaseText = visibleText(renderToStaticMarkup(createElement<ThemeShowcaseProps>(ThemeShowcase, { demo })))
        const expected = [
          demo.shopName,
          demo.tagline as string,
          ...demo.products.flatMap((p) => [p.name, formatMinorUnits(p.priceMinorUnits, demo.currency)]),
        ]
        for (const item of expected) expect(showcaseText).toContain(item)

        const reference = visibleText(demoFor(demo, CANONICAL_THEME_IDS[0]))
        for (const id of CANONICAL_THEME_IDS) {
          const themed = visibleText(demoFor(demo, id))
          expect(themed).toBe(reference)
          for (const item of expected) expect(themed).toContain(item)
          // The showcase's own demo region carries the same text as every Theme's drawing.
          expect(showcaseText).toContain(themed)
        }
      }),
      { numRuns: 100 },
    )
  })
})
