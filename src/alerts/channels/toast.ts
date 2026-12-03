// Toast channel (Requirements 9.6, 9.7, 9.8, 10.4). A tiny external store; OrderAlertToast.tsx
// renders it and owns the 8 s timers, so this module has no timers or DOM.
import type { Order } from '../../storefront/api/contract'
import { formatOrderTotal } from '../../storefront/ordersInbox'

export const TOAST_MAX = 3
export const TOAST_MS = 8_000

export interface ToastItem {
  id: number
  /** Bumps on every change of the toast, so the view restarts its 8 s timer. */
  version: number
  kind: 'order' | 'merged' | 'info'
  /** Shop whose Orders_Inbox the button opens. Absent for an info toast. */
  shopId?: string
  text: string
}

export interface OrderToastInput {
  shopId: string
  shopName: string
  order: Order
}

let items: readonly ToastItem[] = []
let nextId = 1
const listeners = new Set<() => void>()

const emit = () => {
  for (const l of [...listeners]) l()
}

export const getToasts = (): readonly ToastItem[] => items
export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function itemCountOf(order: Order): number {
  return order.lines.reduce((n, l) => n + l.quantity, 0)
}

export function orderToastText(shopName: string, order: Order): string {
  const n = itemCountOf(order)
  return `${shopName}: ${order.customerName}, ${n} ${n === 1 ? 'item' : 'items'}, ${formatOrderTotal(order)}`
}

/** Shows one order Toast. With three on screen, further orders merge into the last one as a count. */
export function showOrderToast(input: OrderToastInput): void {
  const text = orderToastText(input.shopName, input.order)
  if (items.length < TOAST_MAX) {
    items = [...items, { id: nextId++, version: 0, kind: 'order', shopId: input.shopId, text }]
  } else {
    const last = items[items.length - 1]
    if (!last) return
    // The merged toast covers the last visible toast plus this one, then grows by one each time.
    const count = last.kind === 'merged' ? Number(/^(\d+)/.exec(last.text)?.[1] ?? 1) + 1 : 2
    const merged: ToastItem = {
      id: last.id,
      version: last.version + 1,
      kind: 'merged',
      shopId: input.shopId,
      text: `${count} new orders. Latest: ${text}`,
    }
    items = [...items.slice(0, -1), merged]
  }
  emit()
}

/** A plain message toast, for example the one that confirms an alert channel and repeats the Open_App_Notice. */
export function showInfoToast(text: string): void {
  if (items.length >= TOAST_MAX) items = items.slice(1)
  items = [...items, { id: nextId++, version: 0, kind: 'info', text }]
  emit()
}

export function dismissToast(id: number): void {
  if (!items.some((t) => t.id === id)) return
  items = items.filter((t) => t.id !== id)
  emit()
}

export function clearToasts(): void {
  items = []
  emit()
}
