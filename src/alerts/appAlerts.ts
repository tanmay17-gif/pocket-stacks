// The one Alert_Center and the one multi-shop Orders_Poller of the page (Requirements 9.1, 11.11).
// The app shell calls `startAppAlerts()` once; screens read from the shared poller and never start
// their own, so two screens never poll one shop.
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import type { Order } from '../storefront/api/contract'
import { createAlertCenter, type AlertCenter } from './alertCenter'
import { createMultiShopPoller, type MultiShopPoller } from './multiShopPoller'

type RaiseHandler = (shopId: string, orders: Order[]) => void

let raiseHandler: RaiseHandler = () => undefined
let badge = 0
const badgeListeners = new Set<(n: number) => void>()

/** Alert channels (toast, sound, ...) register here. */
export function setAlertRaiseHandler(handler: RaiseHandler): void {
  raiseHandler = handler
}

export function getAlertBadge(): number {
  return badge
}

export function subscribeAlertBadge(listener: (n: number) => void): () => void {
  badgeListeners.add(listener)
  return () => badgeListeners.delete(listener)
}

let center: AlertCenter | undefined
let poller: MultiShopPoller | undefined
let stopWatching: (() => void) | undefined

export function getAppAlertCenter(): AlertCenter {
  center ??= createAlertCenter({
    db,
    raise: (shopId, orders) => raiseHandler(shopId, orders),
    onBadgeChange: (n) => {
      badge = n
      for (const l of [...badgeListeners]) l(n)
    },
  })
  return center
}

export function getAppPoller(): MultiShopPoller {
  poller ??= createMultiShopPoller({ db, alertCenter: getAppAlertCenter() })
  return poller
}

/** Starts watching every Published_Shop. Safe to call more than once. */
export function startAppAlerts(): () => void {
  const p = getAppPoller()
  p.start()
  if (!stopWatching) {
    // A publish, an update of the token or an unpublish (in this tab or another) changes the rows.
    const sub = liveQuery(() => db.publications.toArray()).subscribe({
      next: () => void p.refresh(),
      error: () => undefined,
    })
    stopWatching = () => sub.unsubscribe()
  }
  return () => {
    stopWatching?.()
    stopWatching = undefined
    p.stop()
  }
}
