import type { OrderStatus } from '../api/contract'
import type { ImageItem, OrderStoreAdapter, StoredOrder, StoredStorefront } from './adapter'

/** In-memory OrderStoreAdapter with the same conditional semantics as DynamoDB. For tests and dev. */
export class MemoryAdapter implements OrderStoreAdapter {
  private storefronts = new Map<string, StoredStorefront>()
  private orders = new Map<string, StoredOrder>() // key: `${slug}#${orderId}`
  private idempotency = new Map<string, string>() // key: `${slug}#${clientRequestId}` -> orderId
  private images = new Map<string, ImageItem>() // key: `${slug}#${imageId}`
  private counters = new Map<string, { count: number; ttl: number }>()

  async getStorefront(slug: string): Promise<StoredStorefront | undefined> {
    const item = this.storefronts.get(slug)
    return item ? structuredClone(item) : undefined
  }

  async putStorefront(item: StoredStorefront, opts: { mustNotExist: boolean }): Promise<boolean> {
    if (opts.mustNotExist && this.storefronts.has(item.slug)) return false
    this.storefronts.set(item.slug, structuredClone(item))
    return true
  }

  async transactCreateOrder(
    order: StoredOrder,
    idempotencyKey: string,
  ): Promise<{ created: true; order: StoredOrder } | { created: false }> {
    const orderKey = `${order.slug}#${order.orderId}`
    const idemKey = `${order.slug}#${idempotencyKey}`
    // attribute_not_exists on both items; all-or-nothing, no await between check and write.
    if (this.orders.has(orderKey) || this.idempotency.has(idemKey)) return { created: false }
    this.orders.set(orderKey, structuredClone(order))
    this.idempotency.set(idemKey, order.orderId)
    return { created: true, order: structuredClone(order) }
  }

  async getOrderByClientRequestId(
    slug: string,
    clientRequestId: string,
  ): Promise<StoredOrder | undefined> {
    const orderId = this.idempotency.get(`${slug}#${clientRequestId}`)
    if (orderId === undefined) return undefined
    return this.getOrder(slug, orderId)
  }

  async getOrder(slug: string, orderId: string): Promise<StoredOrder | undefined> {
    const item = this.orders.get(`${slug}#${orderId}`)
    return item ? structuredClone(item) : undefined
  }

  async listOrders(slug: string, since?: string): Promise<StoredOrder[]> {
    const out: StoredOrder[] = []
    for (const o of this.orders.values()) {
      if (o.slug !== slug) continue
      if (since !== undefined && !(o.updatedAt > since)) continue
      out.push(structuredClone(o))
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  private changedAt = new Map<string, string>()

  async getOrdersChangedAt(slug: string): Promise<string | undefined> {
    return this.changedAt.get(slug)
  }

  async touchOrdersChangedAt(slug: string, at: string): Promise<void> {
    const cur = this.changedAt.get(slug)
    if (cur === undefined || at > cur) this.changedAt.set(slug, at)
  }

  async conditionalUpdateStatus(
    slug: string,
    orderId: string,
    expected: OrderStatus,
    next: OrderStatus,
    now: string,
  ): Promise<{ ok: true; order: StoredOrder } | { ok: false }> {
    const item = this.orders.get(`${slug}#${orderId}`)
    if (!item || item.status !== expected) return { ok: false }
    item.status = next
    item.updatedAt = now
    return { ok: true, order: structuredClone(item) }
  }

  async putImageItem(slug: string, imageId: string, item: ImageItem): Promise<void> {
    this.images.set(`${slug}#${imageId}`, { ...item, bytes: item.bytes.slice() })
  }

  async getImageItem(slug: string, imageId: string): Promise<ImageItem | undefined> {
    const item = this.images.get(`${slug}#${imageId}`)
    return item ? { ...item, bytes: item.bytes.slice() } : undefined
  }

  async deleteImageItem(slug: string, imageId: string): Promise<void> {
    this.images.delete(`${slug}#${imageId}`)
  }

  async countImageItems(slug: string): Promise<number> {
    let n = 0
    for (const k of this.images.keys()) if (k.startsWith(`${slug}#`)) n++
    return n
  }

  async deleteAllImageItems(slug: string): Promise<void> {
    for (const k of [...this.images.keys()]) if (k.startsWith(`${slug}#`)) this.images.delete(k)
  }

  private liveByDevice = new Map<string, number>()
  private liveTotal = 0
  async reserveLiveShop(
    deviceHash: string,
    deviceMax: number,
    totalMax: number,
  ): Promise<'ok' | 'device_full' | 'total_full'> {
    const n = this.liveByDevice.get(deviceHash) ?? 0
    if (n >= deviceMax) return 'device_full'
    if (this.liveTotal >= totalMax) return 'total_full'
    this.liveByDevice.set(deviceHash, n + 1)
    this.liveTotal += 1
    return 'ok'
  }
  async releaseLiveShop(deviceHash: string): Promise<void> {
    const n = this.liveByDevice.get(deviceHash) ?? 0
    if (n > 0) this.liveByDevice.set(deviceHash, n - 1)
    if (this.liveTotal > 0) this.liveTotal -= 1
  }
  async incrementCounter(key: string, windowKey: string, ttl: number): Promise<number> {
    const k = `${key}#${windowKey}`
    const entry = this.counters.get(k) ?? { count: 0, ttl }
    entry.count += 1
    this.counters.set(k, entry)
    return entry.count
  }
}
