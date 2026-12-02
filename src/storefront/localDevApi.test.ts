import { afterEach, describe, expect, it } from 'vitest'
import {
  ConflictError,
  ShopNotFoundError,
  UnauthorizedError,
  createOrder,
  fetchOrder,
  pollOrders,
  publish,
  setStorefrontTransport,
  updateOrderStatus,
} from './api/storefrontClient'
import { LOCAL_DEV_BANNER_TEXT, LOCAL_DEV_STORAGE_KEY, createLocalDevApi, type StorageLike } from './localDevApi'

class FakeStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
}

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true }],
}
const request = () => ({
  clientRequestId: crypto.randomUUID(),
  customerName: 'Asha',
  phone: '9876543210',
  lines: [{ productId: 'p1', quantity: 2 }],
})

afterEach(() => setStorefrontTransport(undefined))

describe('local dev API through the client', () => {
  it('runs publish, order, poll and status over localStorage and survives a reload', async () => {
    const storage = new FakeStorage()
    setStorefrontTransport(createLocalDevApi({ storage, publicBaseUrl: 'http://x/' }).api)
    const pub = await publish(storefront)
    const order = await createOrder(pub.slug, request())
    expect(order.totalMinorUnits).toBe(3000)

    // "Reload": new API instance over the same storage sees the same state.
    setStorefrontTransport(createLocalDevApi({ storage }).api)
    expect((await pollOrders(pub.slug, pub.ownerToken)).orders).toHaveLength(1)
    expect((await updateOrderStatus(pub.slug, pub.ownerToken, order.orderId, 'accepted')).status).toBe('accepted')
    expect((await fetchOrder(pub.slug, order.orderId)).status).toBe('accepted')
    expect(storage.data.has(LOCAL_DEV_STORAGE_KEY)).toBe(true)
  })

  it('maps errors to typed errors', async () => {
    const storage = new FakeStorage()
    setStorefrontTransport(createLocalDevApi({ storage }).api)
    const pub = await publish(storefront)
    const order = await createOrder(pub.slug, request())
    await expect(pollOrders(pub.slug, 'wrong')).rejects.toBeInstanceOf(UnauthorizedError)
    await expect(fetchOrder('nope-abcdef', order.orderId)).rejects.toBeInstanceOf(ShopNotFoundError)
    await expect(updateOrderStatus(pub.slug, pub.ownerToken, order.orderId, 'delivered')).rejects.toSatisfy(
      (e) => e instanceof ConflictError && e.order.status === 'new',
    )
  })

  it('notifies on write without carrying state, and receivers use storage', async () => {
    const posted: unknown[] = []
    const storage = new FakeStorage()
    const { api } = createLocalDevApi({
      storage,
      publicBaseUrl: 'http://x/',
      channel: { postMessage: (m) => posted.push(m), addEventListener() {}, removeEventListener() {} },
    })
    setStorefrontTransport(api)
    await publish(storefront)
    expect(posted.length).toBeGreaterThan(0)
    expect(Object.keys(posted[0] as object)).toEqual(['changedAt'])
  })

  it('exports the banner text', () => {
    expect(LOCAL_DEV_BANNER_TEXT.toLowerCase()).toContain('local test data')
  })
})
