// Multi-shop Orders_Poller (Requirements 9.1, 9.12, 9.13, 11.1 to 11.15).
//
// One `startOrdersPoller` per Published_Shop (a `publications` row) and none for a stack without
// one. The poller lives in one place (the instance created by the app shell), and when several tabs
// are open a leader lock (Web Locks API, `localStorage` lease as fallback) lets one tab poll while
// the others read the results from IndexedDB (`orderCache`). The Alert_Ledger stays the single
// record of which orders already raised an alert, so two tabs never alert twice (11.13).
//
// Every clock, timer, random source, lock API and network function is injectable, so the unit tests
// (task 4.4) can run with fake timers.
import type { OrderCacheRow, PocketStacksDB } from '../data/db'
import type { Order } from '../storefront/api/contract'
import { UnauthorizedError, pollOrders as defaultPollOrders } from '../storefront/api/storefrontClient'
import { importOrders as defaultImportOrders } from '../storefront/orderImporter'
import { mergeOrders } from '../storefront/ordersInbox'
import { startOrdersPoller, type PollerDeps } from '../storefront/ordersPoller'
import type { AlertCenter } from './alertCenter'

export const POLL_OPEN_SHOP_MS = 5_000 // Requirement 11.4
export const POLL_FEW_SHOPS_MS = 10_000
export const POLL_MANY_SHOPS_MS = 30_000
export const FEW_SHOPS_LIMIT = 3
export const POLL_JITTER_RATIO = 0.1 // Requirement 11.10
export const FIRST_REQUEST_SPREAD_MS = 500 // Requirement 11.9
export const MAX_REQUESTS_IN_FLIGHT = 2 // Requirement 11.9
export const FOLLOWER_READ_MS = 5_000
export const LEADER_LOCK_NAME = 'pocketstacks-orders-poller'
export const LEASE_STORAGE_KEY = 'pocketstacks.pollerLease'
export const LEASE_MS = 15_000

/** Poll interval of one shop while the app is visible and online (Requirement 11.4). */
export function intervalForShop(isOpenShop: boolean, publishedShopCount: number): number {
  if (isOpenShop) return POLL_OPEN_SHOP_MS
  return publishedShopCount <= FEW_SHOPS_LIMIT ? POLL_FEW_SHOPS_MS : POLL_MANY_SHOPS_MS
}

// ── Lock and lease abstractions ──────────────────────────────────────────────

export interface LockManagerLike {
  request(
    name: string,
    options: { mode?: 'exclusive'; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<unknown>,
  ): Promise<unknown>
}

export interface LeaseStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

type TimerId = ReturnType<typeof setTimeout>

export interface MultiShopPollerDeps {
  db: PocketStacksDB
  alertCenter: Pick<AlertCenter, 'handleOrders' | 'handleUnpublish'>
  pollOrders?: typeof defaultPollOrders
  importOrders?: typeof defaultImportOrders
  startPoller?: typeof startOrdersPoller
  isOnline?: () => boolean
  isVisible?: () => boolean
  /** Epoch milliseconds. Used for the lease and the cache stamp. */
  now?: () => number
  random?: () => number
  setTimer?: (fn: () => void, ms: number) => TimerId
  clearTimer?: (id: TimerId) => void
  /** `null` forces the localStorage lease fallback. Defaults to `navigator.locks` when present. */
  locks?: LockManagerLike | null
  /** `null` means no lease storage: this tab then always polls. Defaults to `localStorage`. */
  leaseStorage?: LeaseStorageLike | null
  tabId?: string
  leaseMs?: number
  followerReadMs?: number
  /** Receives counts and error codes only. */
  log?: (message: string) => void
}

export interface PollerSnapshot {
  /** Orders per Published_Shop (key: stackId), newest first. */
  ordersByShop: Readonly<Record<string, readonly Order[]>>
  /** Shops that exist (a Publication row is present), keyed by stackId. */
  published: Readonly<Record<string, true>>
  /** Shops whose Owner_Token was rejected: show the existing re-publish message (Requirement 11.8). */
  authRejected: Readonly<Record<string, true>>
  isLeader: boolean
}

export interface MultiShopPoller {
  /** Begins leader election and polling. Safe to call twice. */
  start(): void
  stop(): void
  /** Re-reads the Publications: starts new shops, stops unpublished ones (Requirement 9.12). */
  refresh(): Promise<void>
  /** The shop whose Orders_Inbox is open polls every 5 s. Pass `null` when none is open. */
  setOpenShop(stackId: string | null): void
  /** Merges locally changed orders (for example after a status change) into the shared state. */
  applyOrders(stackId: string, orders: Order[]): void
  getSnapshot(): PollerSnapshot
  subscribe(listener: () => void): () => void
}

interface Shop {
  stackId: string
  slug: string
  ownerToken: string
}

interface Running {
  stop: () => void
  intervalMs: number
  ownerToken: string
}

export function createMultiShopPoller(deps: MultiShopPollerDeps): MultiShopPoller {
  const { db, alertCenter } = deps
  const pollOrdersFn = deps.pollOrders ?? defaultPollOrders
  const importOrdersFn = deps.importOrders ?? defaultImportOrders
  const startPoller = deps.startPoller ?? startOrdersPoller
  const isOnline = deps.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const isVisible =
    deps.isVisible ?? (() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'))
  const now = deps.now ?? (() => Date.now())
  const random = deps.random ?? Math.random
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id))
  const locks: LockManagerLike | null =
    deps.locks !== undefined
      ? deps.locks
      : typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks
        ? (navigator.locks as unknown as LockManagerLike)
        : null
  const leaseStorage: LeaseStorageLike | null =
    deps.leaseStorage !== undefined
      ? deps.leaseStorage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null
  const tabId = deps.tabId ?? Math.random().toString(36).slice(2) + now().toString(36)
  const leaseMs = deps.leaseMs ?? LEASE_MS
  const followerReadMs = deps.followerReadMs ?? FOLLOWER_READ_MS
  const log = deps.log ?? (() => undefined)

  let started = false
  let isLeader = false
  let openShop: string | null = null
  let snapshot: PollerSnapshot = { ordersByShop: {}, published: {}, authRejected: {}, isLeader: false }
  const listeners = new Set<() => void>()

  let shops = new Map<string, Shop>()
  const running = new Map<string, Running>()
  const orders = new Map<string, Order[]>() // merged full list per shop
  const cursors = new Map<string, string>() // Poll_Cursor per shop, kept across poller restarts
  const rejected = new Map<string, string>() // stackId -> rejected Owner_Token
  const delivered = new Set<string>() // shops already handed to the Alert_Center once
  const cacheStamp = new Map<string, string>() // last cache row `updatedAt` seen per shop
  const unpublishing = new Set<string>()

  let followerTimer: TimerId | undefined
  let stopElection: (() => void) | undefined
  let unlistenPageHide: (() => void) | undefined
  let reconcileChain: Promise<void> = Promise.resolve()

  // ── State and subscribers ──────────────────────────────────────────────────

  const publish = () => {
    const ordersByShop: Record<string, readonly Order[]> = {}
    const published: Record<string, true> = {}
    const authRejected: Record<string, true> = {}
    for (const id of shops.keys()) {
      published[id] = true
      ordersByShop[id] = orders.get(id) ?? []
      const bad = rejected.get(id)
      if (bad !== undefined) authRejected[id] = true
    }
    snapshot = { ordersByShop, published, authRejected, isLeader }
    for (const l of [...listeners]) l()
  }

  // ── Concurrency cap: at most two requests in flight (Requirement 11.9) ─────

  let inFlight = 0
  const waiting: Array<() => void> = []
  const acquire = (): Promise<void> => {
    if (inFlight < MAX_REQUESTS_IN_FLIGHT) {
      inFlight += 1
      return Promise.resolve()
    }
    return new Promise((resolve) => waiting.push(resolve))
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next() // the slot passes on directly
    else inFlight -= 1
  }

  // ── Handing results to the shared state, the cache and the Alert_Center ────

  const writeCache = async (stackId: string, authRejected: boolean) => {
    const row: OrderCacheRow = {
      stackId,
      orders: orders.get(stackId) ?? [],
      updatedAt: new Date(now()).toISOString(),
      ...(authRejected ? { authRejected: true } : {}),
    }
    cacheStamp.set(stackId, row.updatedAt)
    try {
      await db.orderCache.put(row)
    } catch (e) {
      log(`order cache write failed: ${errorCode(e)}`)
    }
  }

  const deliver = async (stackId: string, batch: Order[], fromPoll: boolean) => {
    if (!shops.has(stackId) || unpublishing.has(stackId)) return
    const before = orders.get(stackId) ?? []
    const merged = batch.length > 0 ? mergeOrders(before, batch) : before
    orders.set(stackId, merged)
    const firstDelivery = !delivered.has(stackId)
    delivered.add(stackId)
    publish()
    if (fromPoll && batch.length > 0) {
      void importOrdersFn(batch, stackId, db).catch((e) => log(`order import failed: ${errorCode(e)}`))
    }
    // An empty answer for an unchanged cursor needs no alert work, except the first one of a shop,
    // which marks the shop as watched so later orders are not mistaken for its first snapshot.
    if (batch.length > 0 || firstDelivery) {
      try {
        await alertCenter.handleOrders(stackId, [...merged])
      } catch (e) {
        log(`alert center failed: ${errorCode(e)}`)
      }
    }
    if (fromPoll && (batch.length > 0 || firstDelivery)) await writeCache(stackId, false)
  }

  // ── Leader: one startOrdersPoller per Published_Shop ───────────────────────

  const shopCount = () => shops.size

  const startShop = (shop: Shop, initialDelayMs: number) => {
    const intervalMs = intervalForShop(openShop === shop.stackId, shopCount())
    const pollerDeps: PollerDeps = {
      pollOrders: async (slug, token, since) => {
        await acquire()
        try {
          const res = await pollOrdersFn(slug, token, since ?? cursors.get(shop.stackId))
          cursors.set(shop.stackId, res.serverTime)
          return res
        } finally {
          release()
        }
      },
      onOrders: (batch) => void deliver(shop.stackId, batch, true),
      onAuthRejected: () => {
        // Only this shop stops (Requirement 11.8). The Owner_Token that failed is remembered, so a
        // re-publish with a new token starts it again.
        running.delete(shop.stackId)
        rejected.set(shop.stackId, shop.ownerToken)
        publish()
        void writeCache(shop.stackId, true)
      },
      isOnline,
      isVisible,
      baseIntervalMs: intervalMs,
      jitterRatio: POLL_JITTER_RATIO,
      initialDelayMs,
      random,
      setTimer,
      clearTimer,
    }
    const stop = startPoller(shop.slug, shop.ownerToken, pollerDeps)
    running.set(shop.stackId, { stop, intervalMs, ownerToken: shop.ownerToken })
  }

  /** Brings the running pollers in line with the Publications, the open shop and the shop count. */
  const reconcileLeader = () => {
    // Open shop first, so it makes the first request.
    const ordered = [...shops.values()].sort((a, b) =>
      a.stackId === openShop ? -1 : b.stackId === openShop ? 1 : 0,
    )
    for (const [id, r] of [...running]) {
      const shop = shops.get(id)
      if (!shop || shop.ownerToken !== r.ownerToken) {
        r.stop()
        running.delete(id)
      }
    }
    let spread = 0
    for (const shop of ordered) {
      const bad = rejected.get(shop.stackId)
      if (bad !== undefined) {
        if (bad === shop.ownerToken) continue // stays stopped until the shop is published again
        rejected.delete(shop.stackId)
        void writeCache(shop.stackId, false)
      }
      const wanted = intervalForShop(openShop === shop.stackId, shopCount())
      const have = running.get(shop.stackId)
      if (have && have.intervalMs === wanted) continue
      if (have) {
        have.stop()
        running.delete(shop.stackId)
        // A restart for a new interval polls on its own schedule; the cursor is kept.
        startShop(shop, spread++ * FIRST_REQUEST_SPREAD_MS + (openShop === shop.stackId ? 0 : wanted))
        continue
      }
      startShop(shop, spread++ * FIRST_REQUEST_SPREAD_MS)
    }
  }

  const stopAllPollers = () => {
    for (const r of running.values()) r.stop()
    running.clear()
  }

  // ── Follower: read what the leader wrote to IndexedDB ──────────────────────

  const readCache = async () => {
    let rows: OrderCacheRow[]
    try {
      rows = await db.orderCache.toArray()
    } catch (e) {
      log(`order cache read failed: ${errorCode(e)}`)
      return
    }
    for (const row of rows) {
      if (!shops.has(row.stackId)) continue
      if (cacheStamp.get(row.stackId) === row.updatedAt) continue
      cacheStamp.set(row.stackId, row.updatedAt)
      if (row.authRejected) {
        const shop = shops.get(row.stackId)
        if (shop) rejected.set(row.stackId, shop.ownerToken)
      } else {
        rejected.delete(row.stackId)
      }
      await deliver(row.stackId, row.orders, false)
      publish()
    }
  }

  const scheduleFollowerRead = () => {
    if (followerTimer !== undefined) clearTimer(followerTimer)
    followerTimer = undefined
    if (!started) return
    followerTimer = setTimer(() => {
      followerTimer = undefined
      if (!started) return
      void (isLeader ? Promise.resolve() : readCache()).finally(scheduleFollowerRead)
    }, followerReadMs)
  }

  // ── Role changes ───────────────────────────────────────────────────────────

  const becomeLeader = () => {
    if (!started || isLeader) return
    isLeader = true
    publish()
    reconcileLeader()
  }

  const becomeFollower = () => {
    if (!isLeader) return
    isLeader = false
    stopAllPollers()
    publish()
  }

  // ── Election: Web Locks API, else a localStorage lease ─────────────────────

  const electWithLocks = (manager: LockManagerLike): (() => void) => {
    const abort = typeof AbortController !== 'undefined' ? new AbortController() : undefined
    let releaseLock: (() => void) | undefined
    let ended = false
    void manager
      .request(LEADER_LOCK_NAME, { mode: 'exclusive', ...(abort ? { signal: abort.signal } : {}) }, () => {
        if (ended) return Promise.resolve()
        return new Promise<void>((resolve) => {
          releaseLock = resolve
          becomeLeader()
        })
      })
      .catch(() => undefined) // an aborted request rejects; there is nothing to clean up
      .finally(() => {
        if (!ended) becomeFollower() // the lock ended without stop(): not leader any more
      })
    return () => {
      ended = true
      abort?.abort()
      releaseLock?.()
      becomeFollower()
    }
  }

  const electWithLease = (storage: LeaseStorageLike): (() => void) => {
    let timer: TimerId | undefined
    let ended = false
    const read = (): { id: string; until: number } | undefined => {
      try {
        const raw = storage.getItem(LEASE_STORAGE_KEY)
        if (!raw) return undefined
        const v = JSON.parse(raw) as { id?: unknown; until?: unknown }
        return typeof v.id === 'string' && typeof v.until === 'number' ? { id: v.id, until: v.until } : undefined
      } catch {
        return undefined
      }
    }
    const tick = () => {
      timer = undefined
      if (ended) return
      const t = now()
      const lease = read()
      if (!lease || lease.until <= t || lease.id === tabId) {
        try {
          storage.setItem(LEASE_STORAGE_KEY, JSON.stringify({ id: tabId, until: t + leaseMs }))
        } catch {
          /* storage full or blocked: fall through to the re-read */
        }
        if (read()?.id === tabId) becomeLeader()
        else becomeFollower()
      } else {
        becomeFollower()
      }
      timer = setTimer(tick, Math.max(1, Math.floor(leaseMs / 3)))
    }
    tick()
    return () => {
      ended = true
      if (timer !== undefined) clearTimer(timer)
      if (read()?.id === tabId) {
        try {
          storage.removeItem(LEASE_STORAGE_KEY)
        } catch {
          /* ignore */
        }
      }
      becomeFollower()
    }
  }

  const startElection = (): (() => void) => {
    if (locks) return electWithLocks(locks)
    if (leaseStorage) return electWithLease(leaseStorage)
    // No coordination available: poll from this tab.
    becomeLeader()
    return () => becomeFollower()
  }

  // ── Publications ───────────────────────────────────────────────────────────

  const doRefresh = async () => {
    const rows = await db.publications.toArray()
    const next = new Map<string, Shop>()
    for (const r of rows) next.set(r.stackId, { stackId: r.stackId, slug: r.slug, ownerToken: r.ownerToken })
    const removed = [...shops.keys()].filter((id) => !next.has(id))
    for (const id of removed) {
      unpublishing.add(id)
      running.get(id)?.stop()
      running.delete(id)
    }
    shops = next
    for (const id of removed) {
      orders.delete(id)
      cursors.delete(id)
      rejected.delete(id)
      delivered.delete(id)
      cacheStamp.delete(id)
      try {
        await db.orderCache.delete(id)
      } catch (e) {
        log(`order cache clear failed: ${errorCode(e)}`)
      }
      await alertCenter.handleUnpublish(id) // drops the shop from the Alert_Badge (Requirement 9.12)
      unpublishing.delete(id)
    }
    if (isLeader) reconcileLeader()
    publish()
    // Show what the last session left in IndexedDB straight away, and keep followers current.
    if (started) await readCache()
  }

  const refresh = (): Promise<void> => {
    reconcileChain = reconcileChain.then(doRefresh).catch((e) => log(`poller refresh failed: ${errorCode(e)}`))
    return reconcileChain
  }

  return {
    start() {
      if (started) return
      started = true
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onHide = () => stopElection?.()
        window.addEventListener('pagehide', onHide)
        unlistenPageHide = () => window.removeEventListener('pagehide', onHide)
      }
      void refresh().then(() => {
        if (!started) return
        stopElection = startElection()
        scheduleFollowerRead()
      })
    },
    stop() {
      if (!started) return
      started = false
      unlistenPageHide?.()
      unlistenPageHide = undefined
      stopElection?.()
      stopElection = undefined
      stopAllPollers()
      if (followerTimer !== undefined) clearTimer(followerTimer)
      followerTimer = undefined
      isLeader = false
      publish()
    },
    refresh,
    setOpenShop(stackId) {
      if (openShop === stackId) return
      openShop = stackId
      if (isLeader) reconcileLeader()
    },
    applyOrders(stackId, incoming) {
      if (!shops.has(stackId) || incoming.length === 0) return
      orders.set(stackId, mergeOrders(orders.get(stackId) ?? [], incoming))
      publish()
      void alertCenter.handleOrders(stackId, [...(orders.get(stackId) ?? [])]).catch(() => undefined)
      void writeCache(stackId, rejected.has(stackId))
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function errorCode(e: unknown): string {
  if (e instanceof UnauthorizedError) return 'unauthorized'
  return e instanceof Error && e.name ? e.name : 'unknown'
}
