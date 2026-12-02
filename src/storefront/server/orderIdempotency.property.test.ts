import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { OrderCreateRequest } from '../api/contract'
import { MemoryAdapter } from './memoryAdapter'
import { createStorefrontService } from './service'

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [
    { id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true },
    { id: 'p2', name: 'Samosa', description: '', priceMinorUnits: 1000, category: 'Snacks', available: true },
    { id: 'p3', name: 'Cake', description: '', priceMinorUnits: 4550, category: 'Snacks', available: true },
  ],
}

async function setup() {
  const adapter = new MemoryAdapter()
  const service = createStorefrontService(adapter)
  const pub = await service.publish({ storefront }, '1.2.3.4')
  const { slug, ownerToken } = pub.body as { slug: string; ownerToken: string }
  return { service, slug, ownerToken }
}

const requestArb = fc.record({
  clientRequestId: fc.uuid(),
  customerName: fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0),
  phone: fc.stringMatching(/^[0-9]{5,15}$/),
  address: fc.option(fc.string({ maxLength: 100 }), { nil: undefined }),
  note: fc.option(fc.string({ maxLength: 100 }), { nil: undefined }),
  lines: fc.uniqueArray(
    fc.record({ productId: fc.constantFrom('p1', 'p2', 'p3'), quantity: fc.integer({ min: 1, max: 99 }) }),
    { minLength: 1, maxLength: 3, selector: (l) => l.productId },
  ),
})

type OrderRequest = OrderCreateRequest
type OrderBody = { orderId: string; totalMinorUnits: number; customerName: string; phone: string }

/**
 * Feature: live-storefront, Property 2: Order creation is idempotent under retries
 * **Validates: Requirements 5.9, 5.10, 5.11, 5.16, 5.17, 5.18**
 */
describe('Property 2: order creation is idempotent under retries', () => {
  async function check(mode: 'sequential' | 'concurrent', req: OrderRequest, retries: number) {
    const { service, slug, ownerToken } = await setup()
    const send = () => service.createOrder(slug, structuredClone(req), '9.9.9.9')
    let results
    if (mode === 'concurrent') {
      results = await Promise.all(Array.from({ length: retries }, send))
    } else {
      results = []
      for (let i = 0; i < retries; i++) results.push(await send())
    }
    // Every response succeeds with 200 or 201, and exactly one is a creation (201).
    for (const r of results) expect([200, 201]).toContain(r.status)
    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    const bodies = results.map((r) => r.body as OrderBody)
    for (const b of bodies) {
      expect(b.orderId).toBe(bodies[0].orderId)
      expect(b.totalMinorUnits).toBe(bodies[0].totalMinorUnits)
      expect(b.customerName).toBe(req.customerName)
      expect(b.phone).toBe(req.phone)
    }
    // Exactly one stored order.
    const polled = await service.pollOrders(slug, ownerToken, {})
    expect((polled.body as { orders: unknown[] }).orders).toHaveLength(1)
  }

  it('returns one order and identical responses for sequential retries', async () => {
    await fc.assert(
      fc.asyncProperty(requestArb, fc.integer({ min: 1, max: 10 }), (req, n) => check('sequential', req, n)),
      { numRuns: 100 },
    )
  })

  it('returns one order and identical responses for concurrent retries', async () => {
    await fc.assert(
      fc.asyncProperty(requestArb, fc.integer({ min: 1, max: 10 }), (req, n) => check('concurrent', req, n)),
      { numRuns: 100 },
    )
  })
})
