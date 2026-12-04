// Unit tests for the storefront server modules (token, schema, pricing, service).
// Requirements: 3.12, 3.13, 5.5, 5.6, 5.9, 5.10, 5.14, 5.18, 6.19, 9.17, 9.18, 9.19, 10.7
import { describe, expect, it } from 'vitest'
import { DdbAdapter } from '../../../infra/server/ddbAdapter'
import { ClientRequestIdSchema, BODY_LIMITS } from '../api/contract'
import { StorefrontSchema } from '../../schema/stack'
import type { StoredOrder } from './adapter'
import { MemoryAdapter } from './memoryAdapter'
import { priceOrder } from './pricing'
import { MAX_IMAGES_PER_SHOP, deleteImage, getImage, putImage, type ImageServiceDeps } from './images'
import { createStorefrontService } from './service'
import { constantTimeEqualHex, generateOwnerToken, hashToken } from './token'

const product = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Item ${id}`,
  description: '',
  priceMinorUnits: 1000,
  category: 'Food',
  available: true,
  ...over,
})
const storefront = (products = [product('p1'), product('p2', { available: false })]) => ({
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products,
})
const orderReq = (over: Record<string, unknown> = {}) => ({
  clientRequestId: crypto.randomUUID(),
  customerName: 'Asha',
  phone: '9876543210',
  lines: [{ productId: 'p1', quantity: 2 }],
  ...over,
})
async function setup(adapter = new MemoryAdapter(), options = {}) {
  const service = createStorefrontService(adapter, options)
  const pub = await service.publish({ storefront: storefront() }, '1.1.1.1')
  const { slug, ownerToken } = pub.body as { slug: string; ownerToken: string }
  return { adapter, service, slug, ownerToken }
}

describe('token module (REQ-3.12, 3.13)', () => {
  it('hashes with a known SHA-256 vector', async () => {
    expect(await hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('generates 43-character unique tokens', async () => {
    const tokens = await Promise.all(Array.from({ length: 50 }, () => generateOwnerToken()))
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(new Set(tokens).size).toBe(50)
  })
  it('compares hex strings in constant-time style', () => {
    expect(constantTimeEqualHex('abcd', 'abcd')).toBe(true)
    expect(constantTimeEqualHex('abcd', 'abce')).toBe(false)
    expect(constantTimeEqualHex('abcd', 'abc')).toBe(false)
  })
  it('z.uuid rejects abc, empty and counter strings (REQ-5.9, 5.14)', () => {
    for (const bad of ['abc', '', '1', '2', '00000000-0000-0000-0000-000000000001']) {
      expect(ClientRequestIdSchema.safeParse(bad).success).toBe(false)
    }
    expect(ClientRequestIdSchema.safeParse(crypto.randomUUID()).success).toBe(true)
  })
})

describe('storefront schema (REQ-10.7)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => product(`p${i}`))
  it('accepts 50 products and rejects 51', () => {
    expect(StorefrontSchema.safeParse(storefront(many(50))).success).toBe(true)
    expect(StorefrontSchema.safeParse(storefront(many(51))).success).toBe(false)
  })
  it('rejects negative and non-integer prices', () => {
    expect(StorefrontSchema.safeParse(storefront([product('a', { priceMinorUnits: -1 })])).success).toBe(false)
    expect(StorefrontSchema.safeParse(storefront([product('a', { priceMinorUnits: 1.5 })])).success).toBe(false)
  })
  it('rejects duplicate product ids', () => {
    expect(StorefrontSchema.safeParse(storefront([product('a'), product('a')])).success).toBe(false)
  })
  it('accepts emoji of 16 and rejects 17', () => {
    expect(StorefrontSchema.safeParse(storefront([product('a', { emoji: 'x'.repeat(16) })])).success).toBe(true)
    expect(StorefrontSchema.safeParse(storefront([product('a', { emoji: 'x'.repeat(17) })])).success).toBe(false)
  })
  it('strips unknown keys', () => {
    const parsed = StorefrontSchema.parse({ ...storefront(), extra: 1, products: [product('a', { evil: true })] })
    expect(parsed).not.toHaveProperty('extra')
    expect(parsed.products[0]).not.toHaveProperty('evil')
  })
})

describe('priceOrder errors (REQ-5.5, 5.6)', () => {
  it('reports unknown and unavailable products by id', () => {
    const sf = StorefrontSchema.parse(storefront())
    expect(priceOrder(sf, [{ productId: 'zzz', quantity: 1 }])).toEqual({ error: 'unknown_product', productId: 'zzz' })
    expect(priceOrder(sf, [{ productId: 'p2', quantity: 1 }])).toEqual({ error: 'unavailable_product', productId: 'p2' })
  })
  it('prices from the stored storefront', () => {
    const sf = StorefrontSchema.parse(storefront())
    expect(priceOrder(sf, [{ productId: 'p1', quantity: 3 }])).toMatchObject({ totalMinorUnits: 3000 })
  })
  it('service maps errors to 400 with the product id', async () => {
    const { service, slug } = await setup()
    const res = await service.createOrder(slug, orderReq({ lines: [{ productId: 'p2', quantity: 1 }] }), '2.2.2.2')
    expect(res).toEqual({ status: 400, body: { error: 'unavailable_product', productId: 'p2' } })
  })
})

describe('order idempotency (REQ-5.10, 5.18)', () => {
  it('first write wins when a retry carries different lines', async () => {
    const { service, slug } = await setup()
    const first = orderReq()
    const a = await service.createOrder(slug, first, '2.2.2.2')
    const b = await service.createOrder(slug, { ...first, customerName: 'Other', lines: [{ productId: 'p1', quantity: 9 }] }, '2.2.2.2')
    expect(a.status).toBe(201)
    expect(b.status).toBe(200)
    expect(b.body).toEqual(a.body)
    expect((b.body as { totalMinorUnits: number }).totalMinorUnits).toBe(2000)
  })
  it('lost race reads the existing order', async () => {
    class RacingAdapter extends MemoryAdapter {
      private lookups = 0
      override async getOrderByClientRequestId(slug: string, id: string) {
        // The first lookup (before the write) sees nothing, as if the winner had not committed yet.
        if (this.lookups++ === 0) return undefined
        return super.getOrderByClientRequestId(slug, id)
      }
      override async transactCreateOrder(order: StoredOrder, key: string) {
        await super.transactCreateOrder({ ...order, orderId: 'W'.repeat(22) }, key) // the winner
        return { created: false as const }
      }
    }
    const { service, slug } = await setup(new RacingAdapter())
    const res = await service.createOrder(slug, orderReq(), '2.2.2.2')
    expect(res.status).toBe(200)
    expect((res.body as { orderId: string }).orderId).toBe('W'.repeat(22))
  })
  it('DdbAdapter maps TransactionCanceledException to created:false', async () => {
    const err = Object.assign(new Error('x'), {
      name: 'TransactionCanceledException',
      CancellationReasons: [{ Code: 'ConditionalCheckFailed' }, { Code: 'None' }],
    })
    const adapter = new DdbAdapter('t', { send: async () => { throw err } } as never)
    const order = { orderId: 'a'.repeat(22), slug: 's-abcdef', ttl: 1 } as unknown as StoredOrder
    expect(await adapter.transactCreateOrder(order, 'k')).toEqual({ created: false })
    const other = new DdbAdapter('t', {
      send: async () => { throw Object.assign(new Error('y'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ThrottlingError' }] }) },
    } as never)
    await expect(other.transactCreateOrder(order, 'k')).rejects.toThrow()
  })
})

describe('conditional status (REQ-6.19)', () => {
  it('returns 409 with the current order for a disallowed transition', async () => {
    const { service, slug, ownerToken } = await setup()
    const created = await service.createOrder(slug, orderReq(), '2.2.2.2')
    const { orderId } = created.body as { orderId: string }
    const res = await service.changeStatus(slug, ownerToken, orderId, { status: 'delivered' })
    expect(res.status).toBe(409)
    expect((res.body as { order: { status: string } }).order.status).toBe('new')
  })
  it('returns 409 with the latest order when the conditional write loses', async () => {
    class Racy extends MemoryAdapter {
      override async conditionalUpdateStatus(slug: string, id: string, _e: never, _n: never, now: string) {
        await super.conditionalUpdateStatus(slug, id, 'new', 'cancelled', now)
        return { ok: false as const }
      }
    }
    const { service, slug, ownerToken } = await setup(new Racy())
    const { orderId } = (await service.createOrder(slug, orderReq(), '2.2.2.2')).body as { orderId: string }
    const res = await service.changeStatus(slug, ownerToken, orderId, { status: 'accepted' })
    expect(res.status).toBe(409)
    expect((res.body as { order: { status: string } }).order.status).toBe('cancelled')
  })
})

describe('body and rate limits (REQ-9.17, 9.18, 9.19)', () => {
  const padded = (value: unknown, bytes: number) => {
    const json = JSON.stringify(value)
    return json + ' '.repeat(bytes - json.length)
  }
  it('publish body of 100 KB + 1 gets 413 and 100 KB does not', async () => {
    const service = createStorefrontService(new MemoryAdapter())
    const body = { storefront: storefront() }
    expect((await service.publish(padded(body, BODY_LIMITS.publish + 1), '1.1.1.1')).status).toBe(413)
    expect((await service.publish(padded(body, BODY_LIMITS.publish), '1.1.1.1')).status).toBe(201)
  })
  it('order body of 16 KB + 1 gets 413', async () => {
    const { service, slug } = await setup()
    expect((await service.createOrder(slug, padded(orderReq(), BODY_LIMITS.orderCreate + 1), '3.3.3.3')).status).toBe(413)
    expect((await service.createOrder(slug, padded(orderReq(), BODY_LIMITS.orderCreate), '3.3.3.3')).status).toBe(201)
  })
  it('rejects publishes from one IP after the configured count', async () => {
    const service = createStorefrontService(new MemoryAdapter(), { publishLimit: { max: 2, windowSeconds: 3600 } })
    const statuses: number[] = []
    for (let i = 0; i < 3; i++) statuses.push((await service.publish({ storefront: storefront() }, '5.5.5.5')).status)
    expect(statuses).toEqual([201, 201, 429])
    expect((await service.publish({ storefront: storefront() }, '6.6.6.6')).status).toBe(201)
  })
})

describe('cover photo on the server (living-stack 4.9, 4.10, 4.11)', () => {
  const COVER = 'C'.repeat(22)
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 1, 2, 3)
  const big = { max: 1_000_000, windowSeconds: 600 }
  const depsOf = (adapter: MemoryAdapter): ImageServiceDeps => ({ adapter, ipLimit: big, shopLimit: big })
  const idN = (i: number) => String(i).padStart(22, 'x')

  it('returns coverImageId in the public response and no photo bytes', async () => {
    const adapter = new MemoryAdapter()
    const service = createStorefrontService(adapter)
    const pub = await service.publish({ storefront: { ...storefront(), coverImageId: COVER } }, '1.1.1.1')
    const { slug } = pub.body as { slug: string }
    const res = await service.getPublicStorefront(slug)
    expect(res.status).toBe(200)
    const body = res.body as { storefront: { coverImageId?: string } }
    expect(body.storefront.coverImageId).toBe(COVER)
    expect(JSON.stringify(res.body)).not.toMatch(/bytes|base64|data:/)
  })

  it('deletes the cover photo with the others on unpublish', async () => {
    const adapter = new MemoryAdapter()
    const { service, slug, ownerToken } = await setup(adapter)
    const deps = depsOf(adapter)
    expect((await putImage(deps, slug, COVER, ownerToken, 'image/jpeg', jpeg, '2.2.2.2')).status).toBe(200)
    expect((await getImage(deps, slug, COVER, undefined)).status).toBe(200)
    expect((await service.unpublish(slug, ownerToken)).status).toBe(200)
    expect(await adapter.countImageItems(slug)).toBe(0)
    expect((await getImage(deps, slug, COVER, undefined)).status).toBe(404)
  })

  it('accepts 51 distinct photos and rejects the 52nd', async () => {
    const adapter = new MemoryAdapter()
    const { slug, ownerToken } = await setup(adapter)
    const deps = depsOf(adapter)
    expect(MAX_IMAGES_PER_SHOP).toBe(51)
    for (let i = 0; i < 51; i++) {
      expect((await putImage(deps, slug, idN(i), ownerToken, 'image/jpeg', jpeg, '2.2.2.2')).status).toBe(200)
    }
    const extra = await putImage(deps, slug, idN(51), ownerToken, 'image/jpeg', jpeg, '2.2.2.2')
    expect(extra.status).toBe(409)
    expect(extra.body).toEqual({ error: 'limit_reached' })
    // Deleting one frees a slot.
    await deleteImage(deps, slug, idN(0), ownerToken, '2.2.2.2')
    expect((await putImage(deps, slug, idN(51), ownerToken, 'image/jpeg', jpeg, '2.2.2.2')).status).toBe(200)
  })
})

describe('publish without a WhatsApp number', () => {
  it('accepts an empty whatsapp and still takes orders', async () => {
    const service = createStorefrontService(new MemoryAdapter())
    const pub = await service.publish({ storefront: { ...storefront(), whatsapp: '' } }, '1.1.1.1', 'device-token-x-aaaa')
    expect(pub.status).toBe(201)
    const { slug } = pub.body as { slug: string }
    expect((await service.createOrder(slug, orderReq(), '2.2.2.2')).status).toBe(201)
  })
})

describe('live shop limits', () => {
  const body = () => ({ storefront: storefront() })
  const dev = (n: number) => `device-token-${n}-aaaa`
  // Publish limit is raised so only the live-shop caps are under test.
  const open = (options = {}) =>
    createStorefrontService(new MemoryAdapter(), { publishLimit: { max: 1000, windowSeconds: 3600 }, ...options })
  const slugOf = (r: { body: unknown }) => r.body as { slug: string; ownerToken: string }

  it('refuses the 3rd live shop from one device with 409 shop_limit', async () => {
    const service = open()
    expect((await service.publish(body(), '1.1.1.1', dev(1))).status).toBe(201)
    expect((await service.publish(body(), '1.1.1.1', dev(1))).status).toBe(201)
    const third = await service.publish(body(), '1.1.1.1', dev(1))
    expect(third.status).toBe(409)
    expect(third.body).toEqual({ error: 'shop_limit' })
    expect((await service.publish(body(), '1.1.1.1', dev(2))).status).toBe(201)
  })

  it('frees the slot on unpublish, and a repeated unpublish frees nothing more', async () => {
    const service = open()
    const first = slugOf(await service.publish(body(), '1.1.1.1', dev(1)))
    await service.publish(body(), '1.1.1.1', dev(1))
    expect((await service.publish(body(), '1.1.1.1', dev(1))).status).toBe(409)
    expect((await service.unpublish(first.slug, first.ownerToken)).status).toBe(200)
    expect((await service.unpublish(first.slug, first.ownerToken)).status).toBe(200)
    expect((await service.publish(body(), '1.1.1.1', dev(1))).status).toBe(201)
    expect((await service.publish(body(), '1.1.1.1', dev(1))).status).toBe(409)
  })

  it('enforces the global cap across devices', async () => {
    const service = open({ maxLiveShops: 3 })
    for (let i = 1; i <= 3; i++) expect((await service.publish(body(), '1.1.1.1', dev(i))).status).toBe(201)
    const over = await service.publish(body(), '1.1.1.1', dev(4))
    expect(over.status).toBe(409)
    expect(over.body).toEqual({ error: 'shop_limit' })
  })

  it('still allows updates, orders, polling and unpublish for existing shops at the cap', async () => {
    const service = open({ maxLiveShops: 1 })
    const shop = slugOf(await service.publish(body(), '1.1.1.1', dev(1)))
    expect((await service.publish(body(), '1.1.1.1', dev(2))).status).toBe(409)
    expect((await service.update(shop.slug, shop.ownerToken, body())).status).toBe(200)
    const order = await service.createOrder(shop.slug, orderReq(), '2.2.2.2')
    expect(order.status).toBe(201)
    expect((await service.pollOrders(shop.slug, shop.ownerToken, {})).status).toBe(200)
    expect((await service.unpublish(shop.slug, shop.ownerToken)).status).toBe(200)
    expect((await service.publish(body(), '1.1.1.1', dev(2))).status).toBe(201)
  })

  it('stores only a hash of the device token', async () => {
    const adapter = new MemoryAdapter()
    const service = createStorefrontService(adapter)
    const { slug } = slugOf(await service.publish(body(), '1.1.1.1', dev(7)))
    const stored = await adapter.getStorefront(slug)
    expect(stored?.deviceHash).toBe(await hashToken(dev(7)))
    expect(JSON.stringify(stored)).not.toContain(dev(7))
  })

  it('counts a request without a device token against its IP', async () => {
    const service = open()
    await service.publish(body(), '9.9.9.9')
    await service.publish(body(), '9.9.9.9', 'bad token!')
    expect((await service.publish(body(), '9.9.9.9')).status).toBe(409)
  })
})
