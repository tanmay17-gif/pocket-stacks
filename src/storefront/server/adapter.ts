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
  /** Hash of the publishing device token. Absent on shops published before the live-shop cap. */
  deviceHash?: string
}

/** Order as stored. `ttl` is epoch seconds, 90 days after creation (Requirement 9.4). */
export interface StoredOrder extends Order {
  ttl: number
  clientRequestId: string
}

/** One stored photo (Requirement 12.12). */
export interface ImageItem {
  bytes: Uint8Array
  mimeType: string
  byteSize: number
  createdAt: string
}

/** Thrown by an adapter whose backing store has no room left for a photo (Local_Dev_API quota). */
export class ImageStorageFullError extends Error {
  constructor() {
    super('image_storage_full')
    this.name = 'ImageStorageFullError'
  }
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
  /**
   * Latest `updatedAt` of any order of the shop, kept in one small item beside META so a poll with
   * an unchanged cursor can answer without reading any Order item (Requirement 11.3).
   * `undefined` means unknown (shops older than this marker): callers then list the orders.
   */
  getOrdersChangedAt(slug: string): Promise<string | undefined>
  /** Raises the marker to `at` when `at` is later than the stored value. Never lowers it. */
  touchOrdersChangedAt(slug: string, at: string): Promise<void>
  /** Sets status only when the stored status equals `expected` (Requirement 6.3). */
  conditionalUpdateStatus(
    slug: string,
    orderId: string,
    expected: OrderStatus,
    next: OrderStatus,
    now: string,
  ): Promise<{ ok: true; order: StoredOrder } | { ok: false }>
  /**
   * Takes one live-shop slot for a device and one from the global total, all or nothing. A slot is
   * refused when the device already holds `deviceMax` or the total already holds `totalMax`.
   */
  reserveLiveShop(
    deviceHash: string,
    deviceMax: number,
    totalMax: number,
  ): Promise<'ok' | 'device_full' | 'total_full'>
  /** Gives back one slot taken by `reserveLiveShop`. Never goes below zero. */
  releaseLiveShop(deviceHash: string): Promise<void>
  /** Increments the counter for `key` within `windowKey` and returns the new count. `ttl` is epoch seconds. */
  incrementCounter(key: string, windowKey: string, ttl: number): Promise<number>
  /** Writes or replaces one Image_Item. */
  putImageItem(slug: string, imageId: string, item: ImageItem): Promise<void>
  getImageItem(slug: string, imageId: string): Promise<ImageItem | undefined>
  /** Succeeds when the item does not exist. */
  deleteImageItem(slug: string, imageId: string): Promise<void>
  countImageItems(slug: string): Promise<number>
  /** Deletes every Image_Item of the shop. Succeeds when there are none. */
  deleteAllImageItems(slug: string): Promise<void>
}
