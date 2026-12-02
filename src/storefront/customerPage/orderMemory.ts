// Remembers order ids in the customer's browser so the Tracking_Page can be
// reopened (REQ-4.15). Only ids are stored, never customer details.
import { OrderIdSchema } from '../api/contract'

const KEY_PREFIX = 'pocketstacks.orders.'
const MAX_REMEMBERED = 20

function key(slug: string): string {
  return `${KEY_PREFIX}${slug}`
}

export function recallOrderIds(slug: string): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(key(slug))
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => OrderIdSchema.safeParse(v).success)
  } catch {
    return []
  }
}

/** Stores the id, newest first, without duplicates. Storage failures are ignored. */
export function rememberOrder(slug: string, orderId: string): void {
  try {
    const ids = [orderId, ...recallOrderIds(slug).filter((id) => id !== orderId)].slice(0, MAX_REMEMBERED)
    globalThis.localStorage?.setItem(key(slug), JSON.stringify(ids))
  } catch {
    // Private mode or quota: the customer can still use the page.
  }
}
