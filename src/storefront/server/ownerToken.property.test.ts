import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MemoryAdapter } from './memoryAdapter'
import { createStorefrontService } from './service'
import { generateOwnerToken, hashToken, verifyToken } from './token'

// Feature: live-storefront, Property 5: Only the issued owner token authorizes owner endpoints
// **Validates: Requirements 3.4, 3.5, 3.6, 3.7**

const BIG = { max: 1_000_000, windowSeconds: 3600 }

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true }],
}

function newService() {
  return createStorefrontService(new MemoryAdapter(), {
    publishLimit: BIG,
    orderIpLimit: BIG,
    orderShopLimit: BIG,
  })
}

/** Wrong-token candidates: undefined, empty, arbitrary strings, and near-misses of the real token. */
function wrongTokens(token: string) {
  const flipped = (token[0] === 'A' ? 'B' : 'A') + token.slice(1)
  return fc.oneof(
    fc.constant<string | undefined>(undefined),
    fc.constant(''),
    fc.string(),
    fc.constant(flipped),
    fc.constant(token.slice(0, -1)),
    fc.constant(token + 'x'),
  )
}

describe('Property 5: owner token authorization', () => {
  it('rejects every token other than the issued one on every owner endpoint with one generic response, and accepts the issued one', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 5 }), fc.string(), async (seed, extra) => {
        const service = newService()
        const pub = await service.publish({ storefront }, '1.2.3.4')
        expect(pub.status).toBe(201)
        const { slug, ownerToken } = pub.body as { slug: string; ownerToken: string }
        const order = await service.createOrder(
          slug,
          {
            clientRequestId: crypto.randomUUID(),
            customerName: 'Asha',
            phone: '9876543210',
            lines: [{ productId: 'p1', quantity: 1 + seed }],
          },
          '5.6.7.8',
        )
        expect(order.status).toBe(201)
        const orderId = (order.body as { orderId: string }).orderId

        // Pick a wrong token deterministically from the generated string plus the near-miss set.
        const candidates: (string | undefined)[] = [
          undefined,
          '',
          extra === ownerToken ? extra + 'z' : extra,
          (ownerToken[0] === 'A' ? 'B' : 'A') + ownerToken.slice(1),
          ownerToken.slice(0, -1),
          ownerToken + 'x',
        ]
        for (const wrong of candidates) {
          expect(await verifyToken(wrong, await hashToken(ownerToken))).toBe(false)
          const results = [
            await service.update(slug, wrong, { storefront }),
            await service.unpublish(slug, wrong),
            await service.pollOrders(slug, wrong, {}),
            await service.changeStatus(slug, wrong, orderId, { status: 'accepted' }),
          ]
          for (const r of results) {
            expect(r.status).toBe(401)
            expect(r.body).toEqual({ error: 'unauthorized' })
          }
          // Same response for a shop that does not exist: existence is not revealed.
          const missing = await service.pollOrders('no-such-shop-abc123', wrong, {})
          expect(missing).toEqual(results[2])
        }

        // Rejected calls changed nothing.
        const publicView = await service.getPublicStorefront(slug)
        expect((publicView.body as { closed: boolean }).closed).toBe(false)
        const poll = await service.pollOrders(slug, ownerToken, {})
        expect((poll.body as { orders: { status: string }[] }).orders[0].status).toBe('new')

        // The issued token succeeds on every owner endpoint.
        expect((await service.update(slug, ownerToken, { storefront })).status).toBe(200)
        expect((await service.pollOrders(slug, ownerToken, {})).status).toBe(200)
        expect((await service.changeStatus(slug, ownerToken, orderId, { status: 'accepted' })).status).toBe(200)
        expect((await service.unpublish(slug, ownerToken)).status).toBe(200)
      }),
      { numRuns: 100 },
    )
  })

  it('verifyToken accepts only the exact issued token for arbitrary strings', async () => {
    const issued = await generateOwnerToken()
    const stored = await hashToken(issued)
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string(), wrongTokens(issued)), async (candidate) => {
        const expected = candidate === issued
        expect(await verifyToken(candidate, stored)).toBe(expected)
      }),
      { numRuns: 200 },
    )
    expect(await verifyToken(issued, stored)).toBe(true)
  })
})
