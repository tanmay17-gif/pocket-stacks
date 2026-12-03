// An unchanged Poll_Cursor gets an empty answer without reading any Order item, in the Lambda
// handler and in the Local_Dev_API (task 4.4).
// Requirements: 11.3, 11.14
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHandler, type HttpApiEvent } from '../../infra/storefrontHandler'
import { createOrder, pollOrders, publish, setStorefrontTransport } from './api/storefrontClient'
import { LocalStorageAdapter, createLocalDevApi, type StorageLike } from './localDevApi'
import { MemoryAdapter } from './server/memoryAdapter'
import { createStorefrontService } from './server/service'

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true }],
}
const orderReq = () => ({
  clientRequestId: crypto.randomUUID(),
  customerName: 'Asha',
  phone: '9876543210',
  lines: [{ productId: 'p1', quantity: 1 }],
})

afterEach(() => {
  setStorefrontTransport(undefined)
  vi.restoreAllMocks()
})

describe('handler', () => {
  async function setup() {
    let clock = Date.parse('2025-01-01T00:00:00Z')
    const now = () => new Date(clock)
    const adapter = new MemoryAdapter()
    const service = createStorefrontService(adapter, { now })
    const handle = createHandler({
      service,
      images: { adapter },
      aiQuota: { incrementAiQuota: async () => 1 },
      ai: async () => ({ statusCode: 200, headers: {}, body: '' }),
      env: { ALLOWED_ORIGIN: 'https://a.example' },
      now,
    })
    const pub = await service.publish({ storefront }, '1.1.1.1')
    const { slug, ownerToken } = pub.body as { slug: string; ownerToken: string }
    const poll = async (since?: string) => {
      const event: HttpApiEvent = {
        rawPath: `/storefronts/${slug}/orders`,
        headers: { authorization: `Bearer ${ownerToken}` },
        queryStringParameters: since === undefined ? null : { since },
        requestContext: { http: { method: 'GET', sourceIp: '1.1.1.1' } },
      }
      const res = await handle(event)
      return { status: res.statusCode, body: JSON.parse(res.body) as { orders: unknown[]; serverTime: string } }
    }
    return { service, adapter, slug, poll, advance: (ms: number) => (clock += ms) }
  }

  it('answers an unchanged cursor with an empty list and reads no Order item', async () => {
    const { service, adapter, slug, poll, advance } = await setup()
    advance(1_000)
    await service.createOrder(slug, orderReq(), '2.2.2.2')
    advance(1_000)
    const first = await poll()
    expect(first.body.orders).toHaveLength(1)
    const list = vi.spyOn(adapter, 'listOrders')
    advance(1_000)
    const again = await poll(first.body.serverTime)
    expect(again.status).toBe(200)
    expect(again.body.orders).toEqual([])
    expect(list).not.toHaveBeenCalled()
  })

  it('returns only the changed order once something changes after the cursor', async () => {
    const { service, slug, poll, advance } = await setup()
    advance(1_000)
    await service.createOrder(slug, orderReq(), '2.2.2.2')
    const first = await poll()
    advance(1_000)
    await service.createOrder(slug, orderReq(), '2.2.2.2')
    const next = await poll(first.body.serverTime)
    expect(next.body.orders).toHaveLength(1)
  })
})

describe('Local_Dev_API', () => {
  class FakeStorage implements StorageLike {
    data = new Map<string, string>()
    getItem(k: string) {
      return this.data.get(k) ?? null
    }
    setItem(k: string, v: string) {
      this.data.set(k, v)
    }
  }

  it('answers an unchanged cursor with an empty list and reads no Order item', async () => {
    setStorefrontTransport(createLocalDevApi({ storage: new FakeStorage(), channel: { postMessage() {}, close() {} } as never }).api)
    const pub = await publish(storefront)
    await createOrder(pub.slug, orderReq())
    const first = await pollOrders(pub.slug, pub.ownerToken)
    expect(first.orders).toHaveLength(1)
    const list = vi.spyOn(LocalStorageAdapter.prototype, 'listOrders')
    // A cursor later than every order change: nothing changed since.
    const later = new Date(Date.parse(first.serverTime) + 1_000).toISOString()
    const again = await pollOrders(pub.slug, pub.ownerToken, later)
    expect(again.orders).toEqual([])
    expect(list).not.toHaveBeenCalled()
  })
})
