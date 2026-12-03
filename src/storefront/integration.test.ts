import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ShopNotFoundError,
  createOrder,
  fetchOrder,
  fetchPublicStorefront,
  pollOrders,
  publish,
  setStorefrontTransport,
  unpublish,
  updateOrderStatus,
} from './api/storefrontClient'
import { LOCAL_DEV_STORAGE_KEY, createLocalDevApi, type ChannelLike, type StorageLike } from './localDevApi'

class FakeStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
}

/** A BroadcastChannel stand-in: posts reach every other endpoint on the bus. */
class Bus {
  endpoints: Endpoint[] = []
  connect(): Endpoint {
    const e = new Endpoint(this)
    this.endpoints.push(e)
    return e
  }
}
class Endpoint implements ChannelLike {
  listeners = new Set<() => void>()
  private bus: Bus
  constructor(bus: Bus) {
    this.bus = bus
  }
  postMessage(_message: unknown) {
    for (const other of this.bus.endpoints) {
      if (other === this) continue
      for (const l of other.listeners) l()
    }
  }
  addEventListener(_t: 'message', l: () => void) {
    this.listeners.add(l)
  }
  removeEventListener(_t: 'message', l: () => void) {
    this.listeners.delete(l)
  }
}

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true }],
}
const orderRequest = () => ({
  clientRequestId: crypto.randomUUID(),
  customerName: 'Asha',
  phone: '9876543210',
  lines: [{ productId: 'p1', quantity: 2 }],
})

afterEach(() => setStorefrontTransport(undefined))

describe('service through the local dev API', () => {
  it('publishes, reads and unpublishes', async () => {
    setStorefrontTransport(createLocalDevApi({ storage: new FakeStorage(), publicBaseUrl: 'http://x/' }).api)
    const pub = await publish(storefront)
    const read = await fetchPublicStorefront(pub.slug)
    expect(read.closed).toBe(false)
    expect(read.storefront.shopName).toBe('Chai Corner')
    await unpublish(pub.slug, pub.ownerToken)
    const after = await fetchPublicStorefront(pub.slug).catch((e) => e)
    // Closed shop: either a closed response or not found, never open.
    expect(after instanceof ShopNotFoundError || after.closed === true).toBe(true)
  })

  it('moves an order from new to delivered', async () => {
    setStorefrontTransport(createLocalDevApi({ storage: new FakeStorage(), publicBaseUrl: 'http://x/' }).api)
    const pub = await publish(storefront)
    const order = await createOrder(pub.slug, orderRequest())
    expect(order.status).toBe('new')
    for (const next of ['accepted', 'ready', 'delivered'] as const) {
      expect((await updateOrderStatus(pub.slug, pub.ownerToken, order.orderId, next)).status).toBe(next)
    }
    expect((await fetchOrder(pub.slug, order.orderId)).status).toBe('delivered')
    const polled = await pollOrders(pub.slug, pub.ownerToken)
    expect(polled.orders.map((o) => o.status)).toEqual(['delivered'])
  })
})

describe('two tabs', () => {
  it('survives a reload and never treats a BroadcastChannel message as state', async () => {
    const storage = new FakeStorage()
    const bus = new Bus()
    const tabA = createLocalDevApi({ storage, channel: bus.connect(), publicBaseUrl: 'http://x/' })
    const tabB = createLocalDevApi({ storage, channel: bus.connect(), publicBaseUrl: 'http://x/' })
    let notices = 0
    tabB.onChange(() => notices++)

    setStorefrontTransport(tabA.api)
    const pub = await publish(storefront)
    const order = await createOrder(pub.slug, orderRequest())
    expect(notices).toBeGreaterThan(0)

    // Tab B sees tab A's state by reading storage.
    setStorefrontTransport(tabB.api)
    expect((await pollOrders(pub.slug, pub.ownerToken)).orders).toHaveLength(1)

    // A forged message carrying state changes nothing.
    const before = storage.getItem(LOCAL_DEV_STORAGE_KEY)
    const forger = bus.connect()
    forger.postMessage({ orders: [], status: 'delivered', items: {} })
    expect(storage.getItem(LOCAL_DEV_STORAGE_KEY)).toBe(before)
    expect((await fetchOrder(pub.slug, order.orderId)).status).toBe('new')

    // Reload: fresh instances over the same storage keep the state.
    const reloaded = createLocalDevApi({ storage, channel: bus.connect(), publicBaseUrl: 'http://x/' })
    setStorefrontTransport(reloaded.api)
    expect((await updateOrderStatus(pub.slug, pub.ownerToken, order.orderId, 'accepted')).status).toBe('accepted')
    setStorefrontTransport(tabA.api)
    expect((await fetchOrder(pub.slug, order.orderId)).status).toBe('accepted')
  })
})

describe('infra/template.yaml', () => {
  const t = readFileSync(new URL('../../infra/template.yaml', import.meta.url), 'utf8')
  const block = (name: string) => {
    const m = new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)*)`, 'm').exec(t)
    expect(m, `resource ${name}`).not.toBeNull()
    return m![1]!
  }

  it('uses Node 22 for the function', () => {
    expect(t).toMatch(/Runtime: nodejs22\.x/)
    expect([...t.matchAll(/Runtime: (\S+)/g)].every((m) => m[1] === 'nodejs22.x')).toBe(true)
  })

  it('uses on-demand billing and a ttl attribute', () => {
    const table = block('OrderStoreTable')
    expect(table).toMatch(/BillingMode: PAY_PER_REQUEST/)
    expect(table).not.toMatch(/ProvisionedThroughput/)
    expect(table).toMatch(/TimeToLiveSpecification:\n\s+AttributeName: ttl\n\s+Enabled: true/)
  })

  it('limits CORS to AppOrigin with no wildcard', () => {
    const api = block('StorefrontHttpApi')
    expect(api).toMatch(/AllowOrigins:\n\s+- !Ref AppOrigin\n/)
    expect(api).not.toMatch(/'?\*'?\s*$/m)
  })

  it('sets stage throttling', () => {
    const api = block('StorefrontHttpApi')
    expect(api).toMatch(/ThrottlingRateLimit: !Ref ThrottlingRateLimit/)
    expect(api).toMatch(/ThrottlingBurstLimit: !Ref ThrottlingBurstLimit/)
  })

  it('grants least-privilege IAM', () => {
    const fn = block('StorefrontFunction')
    const actions = [...fn.matchAll(/^\s+- ((?:dynamodb|bedrock|s3|logs|iam|\*)[\w:*]*)$/gm)].map((m) => m[1])
    expect(actions.sort()).toEqual(
      ['dynamodb:DeleteItem', 'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query', 'dynamodb:UpdateItem'].sort(),
    )
    expect(fn).toMatch(/Resource: !GetAtt OrderStoreTable\.Arn/)
    expect(fn).not.toMatch(/Resource:\s*'?\*'?\s*$/m)
    expect(fn).not.toMatch(/AdministratorAccess|PowerUser|DynamoDBCrudPolicy|\bdynamodb:\*/)
  })

  it('takes the model id from a parameter and hard-codes none', () => {
    expect(t).toMatch(/GeminiModelId:\n\s+Type: String/)
    expect(t).toMatch(/GEMINI_MODEL_ID: !Ref GeminiModelId/)
    expect(t).not.toMatch(/gemini-\d|gemma|flash|pro-/i)
  })
  it('takes the Gemini key from a NoEcho parameter and hard-codes none', () => {
    expect(t).toMatch(/GeminiApiKey:\n\s+Type: String\n\s+NoEcho: true/)
    expect(t).toMatch(/GEMINI_API_KEY: !Ref GeminiApiKey/)
    expect(t).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/)
  })
  it('has an optional fallback model parameter that is empty by default', () => {
    expect(t).toMatch(/GeminiFallbackModelId:\n\s+Type: String\n\s+Default: ''/)
    expect(t).toMatch(/GEMINI_FALLBACK_MODEL_ID: !Ref GeminiFallbackModelId/)
  })
  it('has no Bedrock permission or parameter', () => {
    expect(t).not.toMatch(/bedrock/i)
  })
})
