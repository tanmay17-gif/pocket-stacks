// Unit tests for the multi-shop poller (task 4.4).
// Requirements: 11.1, 11.3, 11.4, 11.5, 11.7, 11.8, 11.9, 11.12
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { Order } from '../storefront/api/contract'
import { UnauthorizedError } from '../storefront/api/storefrontClient'
import type { PollerDeps } from '../storefront/ordersPoller'
import {
  FIRST_REQUEST_SPREAD_MS,
  POLL_FEW_SHOPS_MS,
  POLL_MANY_SHOPS_MS,
  POLL_OPEN_SHOP_MS,
  createMultiShopPoller,
  intervalForShop,
  type LeaseStorageLike,
  type LockManagerLike,
  type MultiShopPoller,
  type MultiShopPollerDeps,
} from './multiShopPoller'

const dbs: PocketStacksDB[] = []
const pollers: MultiShopPoller[] = []
let counter = 0

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}
const tick = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await settle()
}

async function makeDb(shops: string[]): Promise<PocketStacksDB> {
  const db = new PocketStacksDB(`poller-test-${counter++}`)
  dbs.push(db)
  for (const id of shops) {
    await db.publications.put({ stackId: id, slug: `slug-${id}`, ownerToken: `tok-${id}`, publishedAt: '2025-01-01' })
  }
  return db
}

const order = (id: string, slug: string): Order =>
  ({
    orderId: id,
    slug,
    status: 'new',
    customerName: 'c',
    phone: '1',
    lines: [],
    totalMinorUnits: 1,
    currency: 'USD',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  }) as unknown as Order

const alertCenter = () => ({ handleOrders: vi.fn(async () => undefined), handleUnpublish: vi.fn(async () => undefined) })

interface Env {
  poll: ReturnType<typeof vi.fn>
  log: Array<{ slug: string; at: number }>
  online: boolean
  visible: boolean
}

function makeEnv(): Env {
  const env: Env = { poll: vi.fn(), log: [], online: true, visible: true }
  env.poll.mockImplementation(async (slug: string) => {
    env.log.push({ slug, at: Date.now() })
    return { orders: [], serverTime: new Date().toISOString() }
  })
  return env
}

function make(db: PocketStacksDB, env: Env, over: Partial<MultiShopPollerDeps> = {}): MultiShopPoller {
  const p = createMultiShopPoller({
    db,
    alertCenter: alertCenter(),
    pollOrders: env.poll as unknown as MultiShopPollerDeps['pollOrders'],
    importOrders: (async () => undefined) as unknown as MultiShopPollerDeps['importOrders'],
    isOnline: () => env.online,
    isVisible: () => env.visible,
    random: () => 0,
    locks: null,
    leaseStorage: null,
    ...over,
  })
  pollers.push(p)
  return p
}

const times = (env: Env, slug: string) => env.log.filter((c) => c.slug === slug).map((c) => c.at)
const gaps = (xs: number[]) => xs.slice(1).map((t, i) => t - xs[i]!)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(0)
})
afterEach(async () => {
  for (const p of pollers.splice(0)) p.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const d of dbs.splice(0)) {
    d.close()
    await d.delete()
  }
})

describe('interval table (11.4)', () => {
  it('uses 5 s for the open shop, 10 s for up to 3 shops and 30 s for more', () => {
    expect(intervalForShop(true, 1)).toBe(POLL_OPEN_SHOP_MS)
    expect(intervalForShop(true, 10)).toBe(5_000)
    expect(intervalForShop(false, 1)).toBe(POLL_FEW_SHOPS_MS)
    expect(intervalForShop(false, 3)).toBe(10_000)
    expect(intervalForShop(false, 4)).toBe(POLL_MANY_SHOPS_MS)
    expect(intervalForShop(false, 4)).toBe(30_000)
  })

  it('applies the table to the pollers it starts, and switches when a shop opens', async () => {
    const captured: Array<{ slug: string; deps: PollerDeps }> = []
    const startPoller = ((slug: string, _t: string, deps: PollerDeps) => {
      captured.push({ slug, deps })
      return () => undefined
    }) as unknown as MultiShopPollerDeps['startPoller']
    const intervals = async (ids: string[]) => {
      captured.length = 0
      const p = make(await makeDb(ids), makeEnv(), { startPoller })
      p.start()
      await p.refresh()
      await settle()
      return { p, map: Object.fromEntries(captured.map((c) => [c.slug, c.deps.baseIntervalMs])) }
    }
    const three = await intervals(['a', 'b', 'c'])
    expect(Object.values(three.map)).toEqual([10_000, 10_000, 10_000])
    const four = await intervals(['a', 'b', 'c', 'd'])
    expect(Object.values(four.map)).toEqual([30_000, 30_000, 30_000, 30_000])
    captured.length = 0
    four.p.setOpenShop('c')
    expect(captured.map((c) => [c.slug, c.deps.baseIntervalMs])).toEqual([['slug-c', 5_000]])
  })
})

describe('first-request spread and jitter (11.9, 11.10)', () => {
  it('spaces first requests at least 500 ms apart, open shop first, with at most 10 percent jitter', async () => {
    const captured: Array<{ slug: string; deps: PollerDeps }> = []
    const startPoller = ((slug: string, _t: string, deps: PollerDeps) => {
      captured.push({ slug, deps })
      return () => undefined
    }) as unknown as MultiShopPollerDeps['startPoller']
    const p = make(await makeDb(['a', 'b', 'c']), makeEnv(), { startPoller })
    p.setOpenShop('c')
    p.start()
    await p.refresh()
    await settle()
    expect(captured.map((c) => c.slug)[0]).toBe('slug-c')
    const delays = captured.map((c) => c.deps.initialDelayMs ?? 0)
    expect(delays).toEqual([0, FIRST_REQUEST_SPREAD_MS, 2 * FIRST_REQUEST_SPREAD_MS])
    for (const c of captured) expect(c.deps.jitterRatio).toBe(0.1)
  })

  it('makes real first requests 500 ms apart', async () => {
    const env = makeEnv()
    const p = make(await makeDb(['a', 'b', 'c']), env)
    p.start()
    await p.refresh()
    await settle()
    await tick(2_000)
    const firsts = ['slug-a', 'slug-b', 'slug-c'].map((s) => times(env, s)[0]!).sort((x, y) => x - y)
    expect(firsts).toEqual([0, 500, 1_000])
  })
})

describe('two-request cap (11.9)', () => {
  it('has at most two requests in flight and lets the next one start when one ends', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const resolvers: Array<() => void> = []
    const hang = vi.fn(
      () =>
        new Promise((resolve) => {
          inFlight += 1
          maxInFlight = Math.max(maxInFlight, inFlight)
          resolvers.push(() => {
            inFlight -= 1
            resolve({ orders: [], serverTime: 'x' })
          })
        }),
    )
    const p = make(await makeDb(['a', 'b', 'c', 'd']), makeEnv(), { pollOrders: hang as never })
    p.start()
    await p.refresh()
    await settle()
    await tick(3_000)
    expect(hang).toHaveBeenCalledTimes(2)
    expect(maxInFlight).toBe(2)
    resolvers.shift()!()
    await tick(0)
    expect(hang).toHaveBeenCalledTimes(3)
    expect(maxInFlight).toBe(2)
  })
})

describe('per-shop behaviour', () => {
  it('backs off only the failing shop (11.5)', async () => {
    const env = makeEnv()
    env.poll.mockImplementation(async (slug: string) => {
      env.log.push({ slug, at: Date.now() })
      if (slug === 'slug-a') throw new Error('boom')
      return { orders: [], serverTime: new Date().toISOString() }
    })
    const p = make(await makeDb(['a', 'b']), env)
    p.start()
    await p.refresh()
    await settle()
    await tick(70_000)
    expect(gaps(times(env, 'slug-a')).slice(0, 2)).toEqual([20_000, 40_000])
    expect(gaps(times(env, 'slug-b')).slice(0, 3)).toEqual([10_000, 10_000, 10_000])
  })

  it('doubles hidden-state waits up to 5 minutes (11.5)', async () => {
    const env = makeEnv()
    env.visible = false
    const p = make(await makeDb(['a']), env)
    p.start()
    await p.refresh()
    await settle()
    await tick(25 * 60_000)
    expect(gaps(times(env, 'slug-a')).slice(0, 8)).toEqual([
      20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000, 300_000,
    ])
  })

  it('pauses every shop offline and resumes within 1 s of the online event (11.7)', async () => {
    const et = new EventTarget()
    vi.stubGlobal('window', et)
    const env = makeEnv()
    const p = make(await makeDb(['a', 'b']), env)
    p.start()
    await p.refresh()
    await settle()
    await tick(1_000)
    env.online = false
    await tick(30_000)
    const n = env.log.length
    await tick(10 * 60_000)
    expect(env.log).toHaveLength(n)
    env.online = true
    et.dispatchEvent(new Event('online'))
    await tick(1_000)
    expect(env.log.length).toBeGreaterThan(n)
    expect(new Set(env.log.slice(n).map((c) => c.slug))).toEqual(new Set(['slug-a', 'slug-b']))
  })

  it('stops only the shop whose Owner_Token was rejected and flags it (11.8)', async () => {
    const env = makeEnv()
    env.poll.mockImplementation(async (slug: string) => {
      env.log.push({ slug, at: Date.now() })
      if (slug === 'slug-a') throw new UnauthorizedError('no', 401)
      return { orders: [], serverTime: new Date().toISOString() }
    })
    const p = make(await makeDb(['a', 'b']), env)
    p.start()
    await p.refresh()
    await settle()
    await tick(60_000)
    expect(times(env, 'slug-a')).toHaveLength(1)
    expect(times(env, 'slug-b').length).toBeGreaterThan(3)
    expect(p.getSnapshot().authRejected).toEqual({ a: true })
  })
})

describe('publications (11.1)', () => {
  it('never polls a stack without a Publication', async () => {
    const env = makeEnv()
    const db = await makeDb([])
    await db.stacks.put({ id: 'unpublished' } as never).catch(() => undefined)
    const p = make(db, env)
    p.start()
    await p.refresh()
    await settle()
    await tick(10 * 60_000)
    expect(env.poll).not.toHaveBeenCalled()
    expect(p.getSnapshot().published).toEqual({})
  })

  it('stops polling a shop that is unpublished and tells the Alert_Center', async () => {
    const env = makeEnv()
    const db = await makeDb(['a', 'b'])
    const center = alertCenter()
    const p = make(db, env, { alertCenter: center })
    p.start()
    await p.refresh()
    await settle()
    await tick(11_000)
    await db.publications.delete('a')
    await p.refresh()
    await settle()
    const before = times(env, 'slug-a').length
    await tick(60_000)
    expect(times(env, 'slug-a')).toHaveLength(before)
    expect(center.handleUnpublish).toHaveBeenCalledWith('a')
    expect(times(env, 'slug-b').length).toBeGreaterThan(before)
  })
})

describe('leader election (11.12)', () => {
  /** Minimal exclusive Web Lock manager shared by several pollers. */
  function fakeLocks(): LockManagerLike {
    let held = false
    const queue: Array<() => void> = []
    return {
      request(_name, options, callback) {
        return new Promise((resolve, reject) => {
          const run = async () => {
            held = true
            try {
              resolve(await callback({}))
            } catch (e) {
              reject(e)
            } finally {
              held = false
              queue.shift()?.()
            }
          }
          const entry = () => void run()
          options.signal?.addEventListener('abort', () => {
            const i = queue.indexOf(entry)
            if (i >= 0) {
              queue.splice(i, 1)
              reject(new DOMException('aborted', 'AbortError'))
            }
          })
          if (held) queue.push(entry)
          else entry()
        })
      },
    }
  }

  it('lets one tab poll with the Web Locks API, and the next tab takes over when it stops', async () => {
    const locks = fakeLocks()
    const db = await makeDb(['a'])
    const envA = makeEnv()
    const envB = makeEnv()
    const a = make(db, envA, { locks })
    const b = make(db, envB, { locks })
    a.start()
    await settle()
    b.start()
    await settle()
    await tick(31_000)
    expect(a.getSnapshot().isLeader).toBe(true)
    expect(b.getSnapshot().isLeader).toBe(false)
    expect(envA.poll).toHaveBeenCalled()
    expect(envB.poll).not.toHaveBeenCalled()
    a.stop()
    await settle()
    await tick(31_000)
    expect(b.getSnapshot().isLeader).toBe(true)
    expect(envB.poll).toHaveBeenCalled()
  })

  function fakeLease(): LeaseStorageLike {
    const m = new Map<string, string>()
    return {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
      removeItem: (k) => void m.delete(k),
    }
  }

  it('lets one tab poll with the localStorage lease, and hands over when the leader stops', async () => {
    const leaseStorage = fakeLease()
    const db = await makeDb(['a'])
    const envA = makeEnv()
    const envB = makeEnv()
    const a = make(db, envA, { leaseStorage, tabId: 'tab-a' })
    const b = make(db, envB, { leaseStorage, tabId: 'tab-b' })
    a.start()
    await settle()
    b.start()
    await settle()
    await tick(31_000)
    expect(a.getSnapshot().isLeader).toBe(true)
    expect(b.getSnapshot().isLeader).toBe(false)
    expect(envB.poll).not.toHaveBeenCalled()
    a.stop()
    await settle()
    await tick(31_000)
    expect(b.getSnapshot().isLeader).toBe(true)
    expect(envB.poll).toHaveBeenCalled()
  })

  it('takes the lease over when the leader tab vanished without releasing it', async () => {
    const leaseStorage = fakeLease()
    leaseStorage.setItem('pocketstacks.pollerLease', JSON.stringify({ id: 'dead-tab', until: 15_000 }))
    const env = makeEnv()
    const p = make(await makeDb(['a']), env, { leaseStorage, tabId: 'tab-b' })
    p.start()
    await settle()
    expect(p.getSnapshot().isLeader).toBe(false)
    await tick(16_000)
    expect(p.getSnapshot().isLeader).toBe(true)
  })

  it('shares results with a follower through IndexedDB', async () => {
    const locks = fakeLocks()
    const db = await makeDb(['a'])
    const envA = makeEnv()
    envA.poll.mockImplementation(async (slug: string) => {
      envA.log.push({ slug, at: Date.now() })
      return { orders: [order('o1', slug)], serverTime: new Date().toISOString() }
    })
    const a = make(db, envA, { locks })
    const b = make(db, makeEnv(), { locks })
    a.start()
    await settle()
    b.start()
    await settle()
    await tick(12_000)
    await tick(6_000)
    expect(b.getSnapshot().ordersByShop['a']?.map((o) => o.orderId)).toEqual(['o1'])
  })
})
