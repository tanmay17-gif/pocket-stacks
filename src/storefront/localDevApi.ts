/**
 * Local_Dev_API: the Storefront_API contract served in the browser for development.
 * Runs the same service as the Lambda over a localStorage adapter. All state lives in localStorage
 * under one key. BroadcastChannel carries only a change notice; receivers re-read localStorage and
 * never treat the message as state (Requirements 11.2, 11.3, 11.7).
 * Loaded only through a dynamic import behind `import.meta.env.VITE_LOCAL_DEV` (Requirement 11.6).
 */
import type { OrderStatus } from './api/contract'
import type { ApiRequest, ApiResponse, StorefrontApi } from './api/storefrontClient'
import {
  ImageStorageFullError,
  type ImageItem,
  type OrderStoreAdapter,
  type StoredOrder,
  type StoredStorefront,
} from './server/adapter'
import { deleteImage, getImage, putImage, type ImageServiceDeps } from './server/images'
import { createStorefrontService, type StorefrontService } from './server/service'

export const LOCAL_DEV_BANNER_TEXT = 'Local test data. Not connected to AWS.'
export const LOCAL_DEV_STORAGE_KEY = 'pocketstacks.localdev.v1'
export const LOCAL_DEV_CHANNEL_NAME = 'pocketstacks-localdev'

type Item = object
/** Items keyed like the DynamoDB table: `${pk}|${sk}`. */
interface Doc {
  items: Record<string, Item>
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const shopPk = (slug: string) => `SHOP#${slug}`
const key = (pk: string, sk: string) => `${pk}|${sk}`

/**
 * OrderStoreAdapter over one localStorage document. Every method reads, changes and writes inside one
 * synchronous section (no await between), so one tab never interleaves operations.
 */
export class LocalStorageAdapter implements OrderStoreAdapter {
  private readonly storage: StorageLike
  private readonly onWrite: () => void

  constructor(storage: StorageLike, onWrite: () => void = () => {}) {
    this.storage = storage
    this.onWrite = onWrite
  }

  private read(): Doc {
    const raw = this.storage.getItem(LOCAL_DEV_STORAGE_KEY)
    if (!raw) return { items: {} }
    try {
      const parsed = JSON.parse(raw) as Doc
      return parsed && typeof parsed.items === 'object' && parsed.items ? parsed : { items: {} }
    } catch {
      return { items: {} }
    }
  }

  private write(doc: Doc): void {
    this.storage.setItem(LOCAL_DEV_STORAGE_KEY, JSON.stringify(doc))
    this.onWrite()
  }

  async getStorefront(slug: string): Promise<StoredStorefront | undefined> {
    return this.read().items[key(shopPk(slug), 'META')] as StoredStorefront | undefined
  }

  async putStorefront(item: StoredStorefront, opts: { mustNotExist: boolean }): Promise<boolean> {
    const doc = this.read()
    const k = key(shopPk(item.slug), 'META')
    if (opts.mustNotExist && doc.items[k]) return false
    doc.items[k] = item
    this.write(doc)
    return true
  }

  async transactCreateOrder(
    order: StoredOrder,
    idempotencyKey: string,
  ): Promise<{ created: true; order: StoredOrder } | { created: false }> {
    const doc = this.read()
    const orderKey = key(shopPk(order.slug), `ORDER#${order.orderId}`)
    const idemKey = key(shopPk(order.slug), `IDEMP#${idempotencyKey}`)
    // attribute_not_exists on both items; nothing is written when either exists.
    if (doc.items[orderKey] || doc.items[idemKey]) return { created: false }
    doc.items[orderKey] = order
    doc.items[idemKey] = { orderId: order.orderId }
    this.write(doc)
    return { created: true, order }
  }

  async getOrderByClientRequestId(
    slug: string,
    clientRequestId: string,
  ): Promise<StoredOrder | undefined> {
    const items = this.read().items
    const idem = items[key(shopPk(slug), `IDEMP#${clientRequestId}`)] as { orderId?: string } | undefined
    if (!idem?.orderId) return undefined
    return items[key(shopPk(slug), `ORDER#${idem.orderId}`)] as StoredOrder | undefined
  }

  async getOrder(slug: string, orderId: string): Promise<StoredOrder | undefined> {
    return this.read().items[key(shopPk(slug), `ORDER#${orderId}`)] as StoredOrder | undefined
  }

  async listOrders(slug: string, since?: string): Promise<StoredOrder[]> {
    const prefix = key(shopPk(slug), 'ORDER#')
    const out: StoredOrder[] = []
    for (const [k, v] of Object.entries(this.read().items)) {
      if (!k.startsWith(prefix)) continue
      const o = v as StoredOrder
      if (since !== undefined && !(o.updatedAt > since)) continue
      out.push(o)
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  async getOrdersChangedAt(slug: string): Promise<string | undefined> {
    const item = this.read().items[key(shopPk(slug), 'CHANGED')] as { at?: string } | undefined
    return item?.at
  }

  async touchOrdersChangedAt(slug: string, at: string): Promise<void> {
    const doc = this.read()
    const k = key(shopPk(slug), 'CHANGED')
    const cur = (doc.items[k] as { at?: string } | undefined)?.at
    if (cur !== undefined && cur >= at) return
    doc.items[k] = { at }
    this.write(doc)
  }

  async conditionalUpdateStatus(
    slug: string,
    orderId: string,
    expected: OrderStatus,
    next: OrderStatus,
    now: string,
  ): Promise<{ ok: true; order: StoredOrder } | { ok: false }> {
    const doc = this.read()
    const k = key(shopPk(slug), `ORDER#${orderId}`)
    const item = doc.items[k] as StoredOrder | undefined
    if (!item || item.status !== expected) return { ok: false }
    const updated: StoredOrder = { ...item, status: next, updatedAt: now }
    doc.items[k] = updated
    this.write(doc)
    return { ok: true, order: updated }
  }

  /** Photos are kept as base64 in the one document (Requirement 14.6). */
  async putImageItem(slug: string, imageId: string, item: ImageItem): Promise<void> {
    const doc = this.read()
    doc.items[key(shopPk(slug), `IMAGE#${imageId}`)] = {
      bytes: bytesToBase64(item.bytes),
      mimeType: item.mimeType,
      byteSize: item.byteSize,
      createdAt: item.createdAt,
    }
    try {
      this.write(doc)
    } catch {
      throw new ImageStorageFullError() // localStorage quota (Requirement 14.7)
    }
  }

  async getImageItem(slug: string, imageId: string): Promise<ImageItem | undefined> {
    const raw = this.read().items[key(shopPk(slug), `IMAGE#${imageId}`)] as
      | (Omit<ImageItem, 'bytes'> & { bytes: string })
      | undefined
    return raw ? { ...raw, bytes: base64ToBytes(raw.bytes) } : undefined
  }

  async deleteImageItem(slug: string, imageId: string): Promise<void> {
    const doc = this.read()
    const k = key(shopPk(slug), `IMAGE#${imageId}`)
    if (!(k in doc.items)) return
    delete doc.items[k]
    this.write(doc)
  }

  async countImageItems(slug: string): Promise<number> {
    const prefix = key(shopPk(slug), 'IMAGE#')
    return Object.keys(this.read().items).filter((k) => k.startsWith(prefix)).length
  }

  async deleteAllImageItems(slug: string): Promise<void> {
    const doc = this.read()
    const prefix = key(shopPk(slug), 'IMAGE#')
    const keys = Object.keys(doc.items).filter((k) => k.startsWith(prefix))
    if (keys.length === 0) return
    for (const k of keys) delete doc.items[k]
    this.write(doc)
  }

  async reserveLiveShop(
    deviceHash: string,
    deviceMax: number,
    totalMax: number,
  ): Promise<'ok' | 'device_full' | 'total_full'> {
    const doc = this.read()
    const dk = key(`LIVE#DEVICE#${deviceHash}`, 'COUNT')
    const tk = key('LIVE#TOTAL', 'COUNT')
    const n = (doc.items[dk] as { n: number } | undefined)?.n ?? 0
    const total = (doc.items[tk] as { n: number } | undefined)?.n ?? 0
    if (n >= deviceMax) return 'device_full'
    if (total >= totalMax) return 'total_full'
    doc.items[dk] = { n: n + 1 }
    doc.items[tk] = { n: total + 1 }
    this.write(doc)
    return 'ok'
  }
  async releaseLiveShop(deviceHash: string): Promise<void> {
    const doc = this.read()
    const dk = key(`LIVE#DEVICE#${deviceHash}`, 'COUNT')
    const tk = key('LIVE#TOTAL', 'COUNT')
    const n = (doc.items[dk] as { n: number } | undefined)?.n ?? 0
    const total = (doc.items[tk] as { n: number } | undefined)?.n ?? 0
    if (n > 0) doc.items[dk] = { n: n - 1 }
    if (total > 0) doc.items[tk] = { n: total - 1 }
    this.write(doc)
  }
  async incrementCounter(counterKey: string, windowKey: string, ttl: number): Promise<number> {
    const doc = this.read()
    const k = key(`COUNTER#${counterKey}`, `WINDOW#${windowKey}`)
    const prev = doc.items[k] as { count: number; ttl: number } | undefined
    const count = (prev?.count ?? 0) + 1
    doc.items[k] = { count, ttl: prev?.ttl ?? ttl }
    this.write(doc)
    return count
  }
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const LOCAL_IP = 'local-dev'

function notFound(): ApiResponse {
  return { status: 404, body: { error: 'not_found' } }
}

function dataUrl(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`
}

/** Image routes through the shared images.ts module (Requirements 14.1, 14.5, 14.7). */
async function routeImage(
  images: ImageServiceDeps,
  req: ApiRequest,
  slug: string,
  imageId: string,
): Promise<ApiResponse> {
  try {
    if (req.method === 'PUT') {
      return await putImage(
        images,
        slug,
        imageId,
        req.ownerToken,
        req.contentType ?? '',
        req.bodyBytes ?? new Uint8Array(),
        LOCAL_IP,
      )
    }
    if (req.method === 'DELETE') return await deleteImage(images, slug, imageId, req.ownerToken, LOCAL_IP)
    if (req.method === 'GET') {
      const res = await getImage(images, slug, imageId, undefined)
      if (res.status === 200 && res.body) {
        const mimeType = res.headers['Content-Type'] ?? 'application/octet-stream'
        return { status: 200, body: { url: dataUrl(res.body, mimeType), contentType: mimeType } }
      }
      return res.status === 404 ? notFound() : { status: res.status, body: undefined }
    }
  } catch (e) {
    // A full localStorage can fail even the rate-limit counter write. Prior photos stay as they were.
    if (e instanceof ImageStorageFullError) return { status: 409, body: { error: 'limit_reached' } }
    throw e
  }
  return notFound()
}

/** Maps one request onto the shared service, the same routes as the Lambda. */
export async function routeRequest(
  service: StorefrontService,
  req: ApiRequest,
  images?: ImageServiceDeps,
): Promise<ApiResponse> {
  const url = new URL(req.path, 'http://local.invalid')
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] !== 'storefronts') return notFound()
  const [, slug, sub, orderId] = parts
  const token = req.ownerToken

  if (slug === undefined) {
    return req.method === 'POST' ? service.publish(req.body, LOCAL_IP, req.deviceToken) : notFound()
  }
  if (sub === undefined) {
    if (req.method === 'PUT') return service.update(slug, token, req.body)
    if (req.method === 'DELETE') return service.unpublish(slug, token)
    if (req.method === 'GET') return service.getPublicStorefront(slug)
    return notFound()
  }
  if (sub === 'copy') {
    return req.method === 'GET' && parts.length === 3 ? service.getCopyPayload(slug) : notFound()
  }
  if (sub === 'images') {
    return images && orderId !== undefined && parts.length === 4 ? routeImage(images, req, slug, orderId) : notFound()
  }
  if (sub !== 'orders') return notFound()
  if (orderId === undefined) {
    if (req.method === 'POST') return service.createOrder(slug, req.body, LOCAL_IP)
    if (req.method === 'GET') {
      const since = url.searchParams.get('since')
      return service.pollOrders(slug, token, since === null ? {} : { since })
    }
    return notFound()
  }
  if (req.method === 'GET') return service.getOrder(slug, orderId)
  if (req.method === 'PATCH') return service.changeStatus(slug, token, orderId, req.body)
  return notFound()
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

export interface ChannelLike {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: () => void): void
  removeEventListener(type: 'message', listener: () => void): void
  close?(): void
}

export interface LocalDevApiOptions {
  storage?: StorageLike
  /** Defaults to a BroadcastChannel when the runtime has one. */
  channel?: ChannelLike
  publicBaseUrl?: string
}

export function createLocalDevApi(options: LocalDevApiOptions = {}): {
  api: StorefrontApi
  /** Calls `listener` when another tab reports a change. The message content is ignored. */
  onChange(listener: () => void): () => void
} {
  const storage = options.storage ?? globalThis.localStorage
  const channel =
    options.channel ??
    (typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(LOCAL_DEV_CHANNEL_NAME))
  // The notice carries a timestamp only. No state travels through the channel.
  const adapter = new LocalStorageAdapter(storage, () => channel?.postMessage({ changedAt: Date.now() }))
  const publicBaseUrl =
    options.publicBaseUrl ??
    (typeof location === 'undefined' ? '' : `${location.origin}${location.pathname}`)
  const service = createStorefrontService(adapter, { publicBaseUrl })
  return {
    api: (req) => routeRequest(service, req, { adapter }),
    onChange(listener) {
      if (!channel) return () => {}
      channel.addEventListener('message', listener)
      return () => channel.removeEventListener('message', listener)
    },
  }
}

let instance: ReturnType<typeof createLocalDevApi> | undefined
function shared() {
  instance ??= createLocalDevApi()
  return instance
}

/** The Local_Dev_API bound to this tab's localStorage. */
export const localDevApi: StorefrontApi = (req) => shared().api(req)

/** Subscribes to change notices from other tabs. Re-read state (poll again); never trust the message. */
export function onLocalDevChange(listener: () => void): () => void {
  return shared().onChange(listener)
}
