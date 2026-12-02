import type { Storefront } from '../../schema/stack'
import type { Order, OrderStatus } from '../api/contract'

/** Published storefront as stored. Holds only the Token_Hash, never the Owner_Token (Requirement 3.3). */
export interface StoredStorefront {
  slug: string
  storefront: Storefront
  tokenHash: string
  closed: boolean
  createdAt: string
  updatedAt: string
}

/** Order as stored. `ttl` is epoch seconds, 90 days after creation (Requirement 9.4). */
export interface StoredOrder extends Order {
  ttl: number
  clientRequestId: string
}

/**
 * Storage port shared by DynamoDB, localStorage and in-memory adapters.
 * All methods are async so every adapter has the same race behavior.
 */
export interface OrderStoreAdapter {
  getStorefront(slug: string): Promise<StoredStorefront | undefined>
  /** With `mustNotExist`, behaves as `attribute_not_exists(pk)`. Returns false when the condition fails. */
  putStorefront(item: StoredStorefront, opts: { mustNotExist: boolean }): Promise<boolean>
  /**
   * Writes the order item and the idempotency item atomically. Both carry
   * `attribute_not_exists` conditions (Requirements 5.16, 5.17). If either exists, nothing is written
   * and `{ created: false }` is returned.
   */
  transactCreateOrder(
    order: StoredOrder,
    idempotencyKey: string,
  ): Promise<{ created: true; order: StoredOrder } | { created: false }>
  /** Reads the order through the idempotency item (Requirement 5.18). */
  getOrderByClientRequestId(slug: string, clientRequestId: string): Promise<StoredOrder | undefined>
  getOrder(slug: string, orderId: string): Promise<StoredOrder | undefined>
  /** Orders of a shop, optionally only those with `updatedAt` greater than `since`. */
  listOrders(slug: string, since?: string): Promise<StoredOrder[]>
  /** Sets status only when the stored status equals `expected` (Requirement 6.3). */
  conditionalUpdateStatus(
    slug: string,
    orderId: string,
    expected: OrderStatus,
    next: OrderStatus,
    now: string,
  ): Promise<{ ok: true; order: StoredOrder } | { ok: false }>
  /** Increments the counter for `key` within `windowKey` and returns the new count. `ttl` is epoch seconds. */
  incrementCounter(key: string, windowKey: string, ttl: number): Promise<number>
}
