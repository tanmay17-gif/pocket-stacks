import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { MemoryAdapter } from './memoryAdapter'
import { createStorefrontService } from './service'
import type { Storefront } from '../../schema/stack'

const productArb = (id: string) =>
  fc.record({
    id: fc.constant(id),
    name: fc.string({ minLength: 1, maxLength: 30 }),
    description: fc.string({ maxLength: 30 }),
    priceMinorUnits: fc.integer({ min: 0, max: 10_000_000 }),
    category: fc.string({ minLength: 1, maxLength: 20 }),
    available: fc.constant(true),
  })

// Unique ids by construction: p0..pN-1.
const scenarioArb = fc.integer({ min: 1, max: 10 }).chain((n) =>
  fc.record({
    products: fc.tuple(...Array.from({ length: n }, (_, i) => productArb(`p${i}`))),
    lines: fc.array(
      fc.record({
        productId: fc.integer({ min: 0, max: n - 1 }).map((i) => `p${i}`),
        quantity: fc.integer({ min: 1, max: 99 }),
      }),
      { minLength: 1, maxLength: 20 },
    ),
    // Client-supplied prices and totals the server must ignore (Requirement 5.2).
    fakePrice: fc.integer({ min: 0, max: 1000 }),
    fakeTotal: fc.integer({ min: 0, max: 1000 }),
  }),
)

describe('Property 1: Order totals equal server-priced sum', () => {
  it('stored total equals sum of published price * quantity, ignoring client prices', async () => {
    // **Validates: Requirements 5.1, 5.2, 5.3, 5.4**
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ products, lines, fakePrice, fakeTotal }) => {
        const service = createStorefrontService(new MemoryAdapter())
        const storefront: Storefront = {
          shopName: 'Chai Corner',
          themeId: 'default',
          currency: 'INR',
          whatsapp: '911234567890',
          products,
        }
        const published = await service.publish({ storefront }, '1.1.1.1')
        expect(published.status).toBe(201)
        const slug = (published.body as { slug: string }).slug

        const body = {
          clientRequestId: crypto.randomUUID(),
          customerName: 'Asha',
          phone: '9876543210',
          lines: lines.map((l) => ({ ...l, priceMinorUnits: fakePrice, unitPriceMinorUnits: fakePrice })),
          totalMinorUnits: fakeTotal,
        }
        const created = await service.createOrder(slug, body, '2.2.2.2')
        expect(created.status).toBe(201)
        const order = created.body as {
          orderId: string
          totalMinorUnits: number
          lines: { productId: string; quantity: number; unitPriceMinorUnits: number; lineTotalMinorUnits: number }[]
        }

        const price = new Map(products.map((p) => [p.id, p.priceMinorUnits]))
        const expected = lines.reduce((sum, l) => sum + price.get(l.productId)! * l.quantity, 0)
        expect(order.totalMinorUnits).toBe(expected)
        expect(order.lines.reduce((s, l) => s + l.lineTotalMinorUnits, 0)).toBe(expected)
        for (const [i, l] of order.lines.entries()) {
          expect(l.unitPriceMinorUnits).toBe(price.get(lines[i].productId))
          expect(l.lineTotalMinorUnits).toBe(price.get(lines[i].productId)! * lines[i].quantity)
        }

        // The stored order (read back) carries the same total.
        const read = await service.getOrder(slug, order.orderId)
        expect((read.body as { totalMinorUnits: number }).totalMinorUnits).toBe(expected)
      }),
      { numRuns: 100 },
    )
  })
})
