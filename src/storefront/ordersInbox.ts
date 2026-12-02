// Orders_Inbox logic: pure helpers plus the starter that wires the poller, importer and
// status updates (Requirements 6.3, 6.6 to 6.10, 6.15, 6.17 to 6.20). UI lives in
// src/ui/OrdersInbox.tsx.

import type { PocketStacksDB } from '../data/db'
import { getSetting, setSetting } from '../data/repositories/settingsRepo'
import type { Order, OrderStatus } from './api/contract'
import { ConflictError, UnauthorizedError, pollOrders, updateOrderStatus } from './api/storefrontClient'
import { importOrders } from './orderImporter'
import { startOrdersPoller, type PollerDeps } from './ordersPoller'
import { getPublication } from './publicationStore'
import { ALLOWED_TRANSITIONS } from './server/transitions'

export const PUBLISH_AGAIN_MESSAGE =
  'Your shop needs to be published again before orders can be received. Open Publish and tap Update shop or Publish.'

/** Setting key for the order sound. Missing means off (Requirement 6.10). */
export const ORDER_SOUND_SETTING = 'orderSoundEnabled'

export const STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'New',
  accepted: 'Accepted',
  ready: 'Ready',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
}

export const ACTION_LABELS: Record<OrderStatus, string> = {
  new: 'New',
  accepted: 'Accept',
  ready: 'Mark ready',
  delivered: 'Mark delivered',
  cancelled: 'Cancel order',
}

/** Statuses the owner can move `order` to (Requirement 6.7). */
export function allowedActions(status: OrderStatus): OrderStatus[] {
  return Object.hasOwn(ALLOWED_TRANSITIONS, status) ? [...ALLOWED_TRANSITIONS[status]] : []
}

/** One-line summary of order lines, e.g. "2 x Tea, 1 x Cake" (Requirement 6.6). */
export function summarizeOrderLines(order: Order): string {
  return order.lines.map((l) => `${l.quantity} x ${l.name}`).join(', ')
}

/** Count shown in the badge (Requirement 6.8). */
export function countNewOrders(orders: Order[]): number {
  return orders.filter((o) => o.status === 'new').length
}

/** Adds or replaces orders by id and sorts newest first. Pure. */
export function mergeOrders(current: Order[], incoming: Order[]): Order[] {
  const map = new Map<string, Order>()
  for (const o of current) map.set(o.orderId, o)
  for (const o of incoming) {
    const have = map.get(o.orderId)
    if (!have || have.updatedAt <= o.updatedAt) map.set(o.orderId, o)
  }
  return [...map.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
}

/** Orders in `incoming` with status new whose id is not in `known` (sound trigger, Requirement 6.9). */
export function findArrivedOrders(known: ReadonlySet<string>, incoming: Order[]): Order[] {
  return incoming.filter((o) => o.status === 'new' && !known.has(o.orderId))
}

/** Local time label such as "14:05" or the date for older orders (Requirement 6.6). */
export function formatOrderTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString()} ${time}`
}

export function formatOrderTotal(order: Order): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: order.currency }).format(
      order.totalMinorUnits / 100,
    )
  } catch {
    return `${(order.totalMinorUnits / 100).toFixed(2)} ${order.currency}`
  }
}

export type StatusChangeResult =
  | { kind: 'updated'; order: Order }
  | { kind: 'conflict'; order: Order } // current order from the 409 body (Requirement 6.20)
  | { kind: 'unauthorized' }
  | { kind: 'error'; message: string }

export interface StatusChangeDeps {
  updateOrderStatus: typeof updateOrderStatus
}

/** Sends a status change and maps the outcome for the UI. */
export async function changeOrderStatus(
  slug: string,
  ownerToken: string,
  orderId: string,
  status: OrderStatus,
  deps: StatusChangeDeps = { updateOrderStatus },
): Promise<StatusChangeResult> {
  try {
    return { kind: 'updated', order: await deps.updateOrderStatus(slug, ownerToken, orderId, status) }
  } catch (err) {
    if (err instanceof ConflictError) return { kind: 'conflict', order: err.order }
    if (err instanceof UnauthorizedError) return { kind: 'unauthorized' }
    return { kind: 'error', message: 'Could not update the order. Check your connection and try again.' }
  }
}

export async function loadOrderSound(db: PocketStacksDB): Promise<boolean> {
  return (await getSetting(db, ORDER_SOUND_SETTING)) === 'on'
}

export async function saveOrderSound(db: PocketStacksDB, enabled: boolean): Promise<void> {
  await setSetting(db, ORDER_SOUND_SETTING, enabled ? 'on' : 'off')
}

/**
 * Plays a short original two-note chime generated with Web Audio (no audio file, no third-party
 * sound). Never throws.
 */
export function playOrderSound(): void {
  try {
    const Ctx: typeof AudioContext | undefined =
      typeof AudioContext !== 'undefined' ? AudioContext : undefined
    if (!Ctx) return
    const ctx = new Ctx()
    const start = ctx.currentTime
    const notes: Array<[number, number]> = [
      [660, 0],
      [880, 0.16],
    ]
    for (const [freq, offset] of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, start + offset)
      gain.gain.exponentialRampToValueAtTime(0.2, start + offset + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.3)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start + offset)
      osc.stop(start + offset + 0.32)
    }
    window.setTimeout(() => void ctx.close().catch(() => undefined), 800)
  } catch {
    // Sound is optional.
  }
}

export interface InboxPollingHandlers {
  /** Called with every batch of orders received from a poll. */
  onOrders: (orders: Order[]) => void
  onAuthRejected: () => void
  /** Called with the publication (slug and token) once found. */
  onReady?: (publication: { slug: string; ownerToken: string }) => void
}

export interface InboxPollingDeps {
  pollOrders?: typeof pollOrders
  importOrders?: typeof importOrders
  isOnline?: () => boolean
  isVisible?: () => boolean
  startPoller?: typeof startOrdersPoller
}

/**
 * Starts polling for `stackId`. Reads the `publications` row first and starts nothing, and makes
 * no request, when there is none (Requirement 6.18). Each batch is imported into Local_Records
 * and then handed to the UI. Returns a stop function.
 */
export async function startInboxPolling(
  db: PocketStacksDB,
  stackId: string,
  handlers: InboxPollingHandlers,
  deps: InboxPollingDeps = {},
): Promise<() => void> {
  const publication = await getPublication(db, stackId)
  if (!publication) return () => undefined
  handlers.onReady?.({ slug: publication.slug, ownerToken: publication.ownerToken })

  const pollerDeps: PollerDeps = {
    pollOrders: deps.pollOrders ?? pollOrders,
    isOnline: deps.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine)),
    isVisible:
      deps.isVisible ?? (() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden')),
    onAuthRejected: handlers.onAuthRejected,
    onOrders: (orders) => {
      handlers.onOrders(orders)
      if (orders.length > 0) {
        void (deps.importOrders ?? importOrders)(orders, stackId, db).catch(() => undefined)
      }
    },
  }
  return (deps.startPoller ?? startOrdersPoller)(publication.slug, publication.ownerToken, pollerDeps)
}
