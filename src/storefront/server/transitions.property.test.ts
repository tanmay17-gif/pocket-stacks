import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MemoryAdapter } from './memoryAdapter'
import { createStorefrontService } from './service'
import { ALLOWED_TRANSITIONS, isAllowedTransition } from './transitions'
import type { OrderStatus } from '../api/contract'

const STATUSES: OrderStatus[] = ['new', 'accepted', 'ready', 'delivered', 'cancelled']
const status = fc.constantFrom(...STATUSES)

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true }],
}

async function orderInStatus(from: OrderStatus) {
  const adapter = new MemoryAdapter()
  const service = createStorefrontService(adapter)
  const pub = (await service.publish({ storefront }, '1.1.1.1')).body as { slug: string; ownerToken: string }
  const created = await service.createOrder(
    pub.slug,
    {
      clientRequestId: crypto.randomUUID(),
      customerName: 'Asha',
      phone: '9876543210',
      lines: [{ productId: 'p1', quantity: 1 }],
    },
    '2.2.2.2',
  )
  const orderId = (created.body as { orderId: string }).orderId
  if (from !== 'new') {
    const r = await adapter.conditionalUpdateStatus(pub.slug, orderId, 'new', from, new Date().toISOString())
    expect(r.ok).toBe(true)
  }
  return { service, adapter, slug: pub.slug, ownerToken: pub.ownerToken, orderId }
}

describe('Property 3: Only allowed status transitions succeed', () => {
  /** **Validates: Requirements 6.1, 6.2, 6.5** */
  it('accepts exactly the allowed transitions, returns the order for a repeat, and rejects the rest with the status unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(status, status, async (from, to) => {
        const { service, adapter, slug, ownerToken, orderId } = await orderInStatus(from)
        const res = await service.changeStatus(slug, ownerToken, orderId, { status: to })
        const stored = await adapter.getOrder(slug, orderId)
        if (from === to) {
          expect(res.status).toBe(200)
          expect(stored?.status).toBe(from)
        } else if (ALLOWED_TRANSITIONS[from].includes(to)) {
          expect(res.status).toBe(200)
          expect((res.body as { status: string }).status).toBe(to)
          expect(stored?.status).toBe(to)
        } else {
          expect(res.status).toBe(409)
          expect((res.body as { order: { status: string } }).order.status).toBe(from)
          expect(stored?.status).toBe(from)
        }
      }),
      { numRuns: 100 },
    )
  })

  it('isAllowedTransition matches the requirement 6.1 list for every pair', () => {
    const allowed = new Set(['new>accepted', 'new>cancelled', 'accepted>ready', 'accepted>cancelled', 'ready>delivered', 'ready>cancelled'])
    fc.assert(
      fc.property(status, status, (from, to) => {
        expect(isAllowedTransition(from, to)).toBe(allowed.has(`${from}>${to}`))
      }),
      { numRuns: 100 },
    )
  })
})
