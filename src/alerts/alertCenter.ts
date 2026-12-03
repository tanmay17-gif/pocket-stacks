// Alert_Center: a pure reducer (Requirements 9.5, 9.10, 9.11) plus a small side-effect shell that
// writes the Alert_Ledger before any Alert_Channel runs (9.9), keeps the Alert_Badge (9.2),
// drops an unpublished shop's orders from it (9.12) and logs only counts and error codes (9.14).
import type { AlertLedgerRow, PocketStacksDB } from '../data/db'
import type { Order } from '../storefront/api/contract'
import { addToLedger, clearLedgerForShop, ledgerOrderIdsForShop } from './alertLedgerRepo'

export type AlertReduceResult = {
  toRaise: Order[]
  ledgerAdditions: AlertLedgerRow[]
}

export interface ReduceOptions {
  shopId?: string
  /** True for the first poll of a shop on this device: its orders never raise an alert. */
  isFirstSnapshot?: boolean
  now?: () => Date
}

/**
 * Pure. An order raises an alert only when its status is `new`, it is not in the ledger and it is
 * not part of the shop's first snapshot. Every previously unseen order (first-snapshot ones too)
 * is added to the ledger so a later poll or a reload never raises it. Duplicates within one
 * poll are handled once.
 */
export function reduceOrdersToAlerts(
  ledger: ReadonlySet<string>,
  orders: readonly Order[],
  options: ReduceOptions = {},
): AlertReduceResult {
  const { shopId = '', isFirstSnapshot = false, now = () => new Date() } = options
  const seen = new Set<string>(ledger)
  const toRaise: Order[] = []
  const ledgerAdditions: AlertLedgerRow[] = []
  const raisedAt = now().toISOString()
  for (const order of orders) {
    if (seen.has(order.orderId)) continue
    seen.add(order.orderId)
    if (order.status !== 'new') continue
    ledgerAdditions.push({ orderId: order.orderId, shopId, raisedAt })
    if (!isFirstSnapshot) toRaise.push(order)
  }
  return { toRaise, ledgerAdditions }
}

/** Alert_Badge: orders with status new, summed over all Published_Shops (9.2). */
export function computeAlertBadge(ordersByShop: ReadonlyMap<string, readonly Order[]>): number {
  let total = 0
  for (const orders of ordersByShop.values()) total += orders.filter((o) => o.status === 'new').length
  return total
}

export interface AlertCenterDeps {
  db: PocketStacksDB
  /** Runs the Alert_Channels (toast, sound, ...). Called only after the ledger write succeeded. */
  raise: (shopId: string, orders: Order[]) => void
  onBadgeChange?: (badge: number) => void
  /** Receives counts and error codes only (9.14). */
  log?: (message: string) => void
}

export interface AlertCenter {
  /** Handle one poll result for a shop. Resolves once the ledger is written and channels ran. */
  handleOrders(shopId: string, orders: Order[]): Promise<void>
  /** Stop counting a shop's orders and forget its ledger rows (9.12). */
  handleUnpublish(shopId: string): Promise<void>
  getBadge(): number
}

export function createAlertCenter(deps: AlertCenterDeps): AlertCenter {
  const { db, raise, onBadgeChange, log = () => undefined } = deps
  const ordersByShop = new Map<string, Order[]>()
  const watched = new Set<string>()
  let badge = 0
  // Serialize per call chain so two polls of one shop cannot both pass the ledger read.
  let queue: Promise<void> = Promise.resolve()

  const updateBadge = () => {
    const next = computeAlertBadge(ordersByShop)
    if (next === badge) return
    badge = next
    onBadgeChange?.(badge)
  }

  const run = async (shopId: string, orders: Order[]) => {
    const isFirstSnapshot = !watched.has(shopId)
    const ledger = await ledgerOrderIdsForShop(db, shopId)
    // Another shop's ledger row for the same order id would also block it; check by id.
    const known = new Set<string>(ledger)
    for (const o of orders) {
      if (!known.has(o.orderId) && (await db.alertLedger.get(o.orderId)) !== undefined) known.add(o.orderId)
    }
    const reduced = reduceOrdersToAlerts(known, orders, { shopId, isFirstSnapshot })
    let toRaise = reduced.toRaise
    try {
      // Requirement 9.9: ledger first, channels after. The transactional add is the claim: when
      // another tab wrote the row between our read and this write, we must not raise it again.
      if (reduced.ledgerAdditions.length > 0) {
        const claimed = await addToLedger(db, reduced.ledgerAdditions)
        toRaise = toRaise.filter((o) => claimed.has(o.orderId))
      }
    } catch (e) {
      log(`alert ledger write failed: ${errorCode(e)}`)
      return // no ledger row, so no channel: the order is retried by the next poll
    }
    watched.add(shopId)
    ordersByShop.set(shopId, orders)
    updateBadge()
    if (toRaise.length === 0) return
    log(`alerts raised: ${toRaise.length}`)
    try {
      raise(shopId, toRaise)
    } catch (e) {
      log(`alert channel failed: ${errorCode(e)}`)
    }
  }

  return {
    handleOrders(shopId, orders) {
      const next = queue.then(() => run(shopId, orders))
      queue = next.catch(() => undefined)
      return next
    },
    async handleUnpublish(shopId) {
      await queue
      watched.delete(shopId)
      ordersByShop.delete(shopId)
      updateBadge()
      try {
        await clearLedgerForShop(db, shopId)
      } catch (e) {
        log(`alert ledger clear failed: ${errorCode(e)}`)
      }
    },
    getBadge: () => badge,
  }
}

function errorCode(e: unknown): string {
  return e instanceof Error && e.name ? e.name : 'unknown'
}
