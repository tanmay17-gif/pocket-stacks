import { describe, it } from 'vitest'
import fc from 'fast-check'
import { buildOrderSummaryText, ORDER_SUMMARY_MAX_CHARS } from './orderSummaryText'

// Feature: landing-alerts-remix, Property 4: No secret ids in the WhatsApp text
// **Validates: Requirements 12.4, 12.6, 12.15, 16.5**

// Secret ids carry a distinctive prefix plus random hex so free text (names, notes) cannot contain
// them by accident, while a leak from the builder would still be detected.
const hex = fc.stringMatching(/^[0-9a-f]{12,24}$/)
const secretId = (prefix: string) => hex.map((h) => `${prefix}${h}`)

const freeText = fc.string({ maxLength: 400 })

const lineArb = fc.record({
  name: freeText,
  quantity: fc.integer({ min: 1, max: 99 }),
  lineTotalMinorUnits: fc.integer({ min: 0, max: 10_000_000 }),
})

const scenarioArb = fc.record({
  orderId: secretId('ord-'),
  clientRequestId: secretId('crq-'),
  slug: secretId('slug-'),
  imageIds: fc.array(secretId('img-'), { minLength: 0, maxLength: 4 }),
  shopName: freeText,
  customerName: freeText,
  phone: fc.option(freeText, { nil: undefined }),
  address: fc.option(freeText, { nil: undefined }),
  note: fc.option(freeText, { nil: undefined }),
  lines: fc.array(lineArb, { maxLength: 60 }),
  totalMinorUnits: fc.integer({ min: 0, max: 1_000_000_000 }),
  currency: fc.constantFrom('USD', 'INR', 'EUR', 'JPY', 'GBP'),
})

describe('buildOrderSummaryText', () => {
  it('Property 4: contains no secret ids and is at most 1,000 characters', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        // The real Order and Storefront carry the secret ids; the builder takes them as extra fields
        // and must never copy them into the text.
        const order = {
          customerName: s.customerName,
          phone: s.phone,
          address: s.address,
          note: s.note,
          lines: s.lines,
          totalMinorUnits: s.totalMinorUnits,
          currency: s.currency,
          orderId: s.orderId,
          clientRequestId: s.clientRequestId,
          slug: s.slug,
        }
        const storefront = {
          shopName: s.shopName,
          slug: s.slug,
          images: s.imageIds.map((id) => ({ imageId: id })),
        }
        const text = buildOrderSummaryText(order, storefront)
        const secrets = [s.orderId, s.clientRequestId, s.slug, ...s.imageIds]
        return text.length <= ORDER_SUMMARY_MAX_CHARS && secrets.every((id) => !text.includes(id))
      }),
      { numRuns: 100 },
    )
  })
})
