/**
 * Storefront service: one body of server logic over an OrderStoreAdapter.
 * Used by the Lambda, the Local_Dev_API and tests. Transport-neutral: every method returns
 * `{ status, body }` and never logs. No customer data, tokens or hashes leave this module
 * except in response bodies (Requirements 3.11, 9.13).
 */
import type { ZodType } from 'zod'
import {
  BODY_LIMITS,
  ConflictResponseSchema,
  OrderCreateRequestSchema,
  OrderIdSchema,
  OrderSchema,
  OrdersPollResponseSchema,
  PollQuerySchema,
  PublicStorefrontResponseSchema,
  PublishRequestSchema,
  PublishResponseSchema,
  SlugSchema,
  StatusUpdateRequestSchema,
  UpdateRequestSchema,
  UpdateResponseSchema,
  validationErrorResponse,
  type ErrorResponse,
  type Order,
} from '../api/contract'
import type { CopyPayload } from '../../copy/makeItMine'
import { stripImageIds } from '../../photos/stripPhotos'
import type { Storefront } from '../../schema/stack'
import type { OrderStoreAdapter, StoredOrder } from './adapter'
import { generateOwnerToken, hashToken, randomBase64Url, verifyToken } from './token'
import { isAllowedTransition } from './transitions'
import { priceOrder } from './pricing'

export interface ServiceResult {
  status: number
  body: unknown
}

export interface RateLimit {
  max: number
  windowSeconds: number
}

export interface ServiceOptions {
  now?: () => Date
  /** Prefix of the Public_Link, for example `https://app.example/`. The link is `<base>?s=<slug>`. */
  publicBaseUrl?: string
  publishLimit?: RateLimit
  orderIpLimit?: RateLimit
  orderShopLimit?: RateLimit
  /** Live shops one device may hold. Default 2. */
  maxShopsPerDevice?: number
  /** Live shops in total. Default 500. */
  maxLiveShops?: number
}

export const DEFAULT_PUBLISH_LIMIT: RateLimit = { max: 10, windowSeconds: 3600 }
export const DEFAULT_ORDER_IP_LIMIT: RateLimit = { max: 20, windowSeconds: 600 }
export const DEFAULT_ORDER_SHOP_LIMIT: RateLimit = { max: 100, windowSeconds: 600 }
/** Image_Endpoint write limits (Requirement 12.14). */
export const DEFAULT_IMAGE_IP_LIMIT: RateLimit = { max: 30, windowSeconds: 600 }
export const DEFAULT_IMAGE_SHOP_LIMIT: RateLimit = { max: 60, windowSeconds: 600 }
export const DEFAULT_MAX_SHOPS_PER_DEVICE = 2
export const DEFAULT_MAX_LIVE_SHOPS = 500
const ORDER_TTL_SECONDS = 90 * 24 * 60 * 60
const SLUG_ATTEMPTS = 5

const UNAUTHORIZED: ServiceResult = { status: 401, body: { error: 'unauthorized' } }
const NOT_FOUND: ServiceResult = { status: 404, body: { error: 'not_found' } }

function err(status: number, error: string, extra?: Partial<ErrorResponse>): ServiceResult {
  return { status, body: { error, ...extra } }
}

/** Parses a raw JSON body under a size limit and a schema. Returns field names only on failure. */
function parseBody<T>(
  raw: unknown,
  limit: number,
  schema: ZodType<T>,
): { ok: true; value: T } | { ok: false; result: ServiceResult } {
  let value: unknown = raw
  if (typeof raw === 'string') {
    if (new TextEncoder().encode(raw).length > limit) {
      return { ok: false, result: err(413, 'payload_too_large') }
    }
    try {
      value = JSON.parse(raw)
    } catch {
      return { ok: false, result: err(400, 'validation', { fields: ['(body)'] }) }
    }
  } else if (raw === undefined || raw === null) {
    return { ok: false, result: err(400, 'validation', { fields: ['(body)'] }) }
  } else if (new TextEncoder().encode(JSON.stringify(raw)).length > limit) {
    return { ok: false, result: err(413, 'payload_too_large') }
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) return { ok: false, result: { status: 400, body: validationErrorResponse(parsed.error) } }
  return { ok: true, value: parsed.data }
}

/** Readable slug part from a shop name: lowercase ASCII letters and digits joined by hyphens. */
export function slugReadablePart(shopName: string): string {
  const base = shopName
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '')
  return base || 'shop'
}

const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
function randomSuffix(): string {
  const bytes = new Uint8Array(6)
  globalThis.crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += SUFFIX_ALPHABET[b % SUFFIX_ALPHABET.length]
  return out
}

function toPublicOrder(stored: StoredOrder): Order {
  return OrderSchema.parse(stored)
}

export function createStorefrontService(adapter: OrderStoreAdapter, options: ServiceOptions = {}) {
  const now = options.now ?? (() => new Date())
  const publishLimit = options.publishLimit ?? DEFAULT_PUBLISH_LIMIT
  const orderIpLimit = options.orderIpLimit ?? DEFAULT_ORDER_IP_LIMIT
  const orderShopLimit = options.orderShopLimit ?? DEFAULT_ORDER_SHOP_LIMIT
  const maxPerDevice = options.maxShopsPerDevice ?? DEFAULT_MAX_SHOPS_PER_DEVICE
  const maxLive = options.maxLiveShops ?? DEFAULT_MAX_LIVE_SHOPS
  const baseUrl = options.publicBaseUrl ?? ''

  /** True when the request is within the limit. Raw IPs are hashed before they become keys. */
  async function withinLimit(scope: string, subject: string, limit: RateLimit): Promise<boolean> {
    const nowSec = Math.floor(now().getTime() / 1000)
    const windowKey = String(Math.floor(nowSec / limit.windowSeconds))
    const key = `${scope}#${subject}`
    const count = await adapter.incrementCounter(key, windowKey, nowSec + limit.windowSeconds * 2)
    return count <= limit.max
  }

  async function ipSubject(ip: string): Promise<string> {
    return hashToken(ip)
  }

  /**
   * Owner check. Missing shop, missing token and wrong token all give the same generic 401
   * (Requirements 3.4, 3.6). Hashing runs even when the shop is missing to keep the work similar.
   */
  async function authorize(slug: string, ownerToken: string | undefined) {
    const shop = SlugSchema.safeParse(slug).success ? await adapter.getStorefront(slug) : undefined
    const valid = await verifyToken(ownerToken, shop?.tokenHash ?? '0'.repeat(64))
    if (!shop || !valid) return undefined
    return shop
  }

  async function publish(
    rawBody: unknown,
    clientIp: string,
    deviceToken?: string,
  ): Promise<ServiceResult> {
    const parsed = parseBody(rawBody, BODY_LIMITS.publish, PublishRequestSchema)
    if (!parsed.ok) return parsed.result
    if (!(await withinLimit('publish', await ipSubject(clientIp), publishLimit))) {
      return err(429, 'rate_limited')
    }
    // A missing or malformed device token falls back to the IP, so it never skips the per-device cap.
    const deviceHash = await hashToken(
      deviceToken && /^[A-Za-z0-9-]{8,64}$/.test(deviceToken) ? deviceToken : `ip:${clientIp}`,
    )
    const slot = await adapter.reserveLiveShop(deviceHash, maxPerDevice, maxLive)
    if (slot !== 'ok') return err(409, 'shop_limit')
    const { storefront } = parsed.value
    const ownerToken = await generateOwnerToken()
    const tokenHash = await hashToken(ownerToken)
    const stamp = now().toISOString()
    const readable = slugReadablePart(storefront.shopName)
    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt++) {
      const slug = `${readable}-${randomSuffix()}`
      const stored = await adapter.putStorefront(
        { slug, storefront, tokenHash, closed: false, createdAt: stamp, updatedAt: stamp, deviceHash },
        { mustNotExist: true },
      )
      if (stored) {
        // An empty shop answers an unchanged poll without listing orders (Requirement 11.3).
        await adapter.touchOrdersChangedAt(slug, stamp)
        return {
          status: 201,
          body: PublishResponseSchema.parse({ slug, ownerToken, publicUrl: `${baseUrl}?s=${slug}` }),
        }
      }
    }
    await adapter.releaseLiveShop(deviceHash)
    return err(500, 'internal')
  }

  async function update(
    slug: string,
    ownerToken: string | undefined,
    rawBody: unknown,
  ): Promise<ServiceResult> {
    const shop = await authorize(slug, ownerToken)
    if (!shop) return UNAUTHORIZED
    const parsed = parseBody(rawBody, BODY_LIMITS.publish, UpdateRequestSchema)
    if (!parsed.ok) return parsed.result
    if (shop.closed) return err(404, 'shop_closed')
    // Only the storefront item changes. Existing orders hold their own priced lines (Requirement 5.13).
    await adapter.putStorefront(
      { ...shop, storefront: parsed.value.storefront, updatedAt: now().toISOString() },
      { mustNotExist: false },
    )
    return { status: 200, body: UpdateResponseSchema.parse({ slug }) }
  }

  async function unpublish(slug: string, ownerToken: string | undefined): Promise<ServiceResult> {
    const shop = await authorize(slug, ownerToken)
    if (!shop) return UNAUTHORIZED
    if (!shop.closed) {
      await adapter.putStorefront(
        { ...shop, closed: true, updatedAt: now().toISOString() },
        { mustNotExist: false },
      )
      // Frees the slot. Shops published before the cap carry no deviceHash and held none.
      if (shop.deviceHash) await adapter.releaseLiveShop(shop.deviceHash)
    }
    // The shop is closed first, so no photo is served even if the delete below fails. A retry
    // (the shop is already closed) runs the delete again (Requirements 13.7-13.9).
    try {
      await adapter.deleteAllImageItems(slug)
    } catch {
      return err(503, 'image_cleanup_failed')
    }
    return { status: 200, body: UpdateResponseSchema.parse({ slug }) }
  }

  async function getPublicStorefront(slug: string): Promise<ServiceResult> {
    if (!SlugSchema.safeParse(slug).success) return NOT_FOUND
    const shop = await adapter.getStorefront(slug)
    if (!shop) return NOT_FOUND
    // A closed shop exposes no products (Requirement 2.11).
    const storefront: Storefront = shop.closed
      ? {
          shopName: shop.storefront.shopName,
          themeId: shop.storefront.themeId,
          currency: shop.storefront.currency,
          whatsapp: '',
          products: [],
        }
      : shop.storefront
    return {
      status: 200,
      body: PublicStorefrontResponseSchema.parse({ slug, storefront, closed: shop.closed }),
    }
  }

  /**
   * Make it mine read (Requirements 13.5, 13.8). A 403 with no payload unless the owner turned
   * copyPermission on. Otherwise returns only the Copy_Payload fields: no Image_Ids, no whatsapp,
   * no slug, no Shop_Number, no Orders. The server keeps only the Storefront, so the structure is
   * one starter card that the app's buildCopyStack accepts.
   */
  async function getCopyPayload(slug: string): Promise<ServiceResult> {
    if (!SlugSchema.safeParse(slug).success) return NOT_FOUND
    const shop = await adapter.getStorefront(slug)
    if (!shop) return NOT_FOUND
    if (shop.storefront.copyPermission !== true) return err(403, 'copy_not_allowed')
    const sf = shop.storefront
    // `coverImageId` is not copied: only the fields named below leave the server (Requirement 4.12).
    return {
      status: 200,
      body: {
        name: sf.shopName,
        version: 1,
        collections: {},
        cards: [{ id: 'home', title: sf.shopName, components: [] }],
        questions: [],
        settings: { currency: sf.currency },
        storefront: {
          shopName: sf.shopName,
          ...(sf.tagline !== undefined ? { tagline: sf.tagline } : {}),
          themeId: sf.themeId,
          currency: sf.currency,
          products: sf.products.map((p) => stripImageIds(p)),
        },
      } satisfies CopyPayload,
    }
  }

  async function createOrder(
    slug: string,
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResult> {
    if (!SlugSchema.safeParse(slug).success) return NOT_FOUND
    const parsed = parseBody(rawBody, BODY_LIMITS.orderCreate, OrderCreateRequestSchema)
    if (!parsed.ok) return parsed.result
    const req = parsed.value

    // Retry of a finished request: return the existing order with customer details (Requirements 5.10, 5.15).
    const existing = await adapter.getOrderByClientRequestId(slug, req.clientRequestId)
    if (existing) {
      // Repairs the poll marker when a crash left it behind the order (Requirement 11.3).
      await adapter.touchOrdersChangedAt(slug, existing.updatedAt)
      return { status: 200, body: toPublicOrder(existing) }
    }

    if (!(await withinLimit('order-ip', await ipSubject(clientIp), orderIpLimit))) {
      return err(429, 'rate_limited')
    }
    const shop = await adapter.getStorefront(slug)
    if (!shop) return NOT_FOUND
    if (shop.closed) return err(404, 'shop_closed')
    if (!(await withinLimit('order-shop', slug, orderShopLimit))) return err(429, 'rate_limited')

    const priced = priceOrder(shop.storefront, req.lines)
    if ('error' in priced) {
      return err(400, priced.error === 'unavailable_product' ? 'unavailable_product' : 'validation', {
        productId: priced.productId,
        ...(priced.error === 'unknown_product' ? { fields: ['lines'] } : {}),
      })
    }

    const stamp = now().toISOString()
    const order: StoredOrder = {
      orderId: randomBase64Url(16), // 16 random bytes, 22 characters (Requirement 4.11)
      slug,
      status: 'new',
      customerName: req.customerName,
      phone: req.phone,
      ...(req.address !== undefined ? { address: req.address } : {}),
      ...(req.note !== undefined ? { note: req.note } : {}),
      lines: priced.lines,
      totalMinorUnits: priced.totalMinorUnits,
      currency: shop.storefront.currency,
      createdAt: stamp,
      updatedAt: stamp,
      ttl: Math.floor(now().getTime() / 1000) + ORDER_TTL_SECONDS,
      clientRequestId: req.clientRequestId,
    }
    const result = await adapter.transactCreateOrder(order, req.clientRequestId)
    if (result.created) {
      await adapter.touchOrdersChangedAt(slug, result.order.updatedAt)
      return { status: 201, body: toPublicOrder(result.order) }
    }

    // Lost race or retry: read the existing order through the idempotency item (Requirement 5.18).
    const winner = await adapter.getOrderByClientRequestId(slug, req.clientRequestId)
    if (!winner) return err(500, 'internal')
    await adapter.touchOrdersChangedAt(slug, winner.updatedAt)
    return { status: 200, body: toPublicOrder(winner) }
  }

  async function getOrder(slug: string, orderId: string): Promise<ServiceResult> {
    if (!SlugSchema.safeParse(slug).success || !OrderIdSchema.safeParse(orderId).success) {
      return NOT_FOUND
    }
    const order = await adapter.getOrder(slug, orderId)
    return order ? { status: 200, body: toPublicOrder(order) } : NOT_FOUND
  }

  async function pollOrders(
    slug: string,
    ownerToken: string | undefined,
    query: unknown,
  ): Promise<ServiceResult> {
    const shop = await authorize(slug, ownerToken)
    if (!shop) return UNAUTHORIZED
    const q = PollQuerySchema.safeParse(query ?? {})
    if (!q.success) return { status: 400, body: validationErrorResponse(q.error) }
    const since = q.data.since
    if (since !== undefined) {
      // Poll_Cursor with no change: answer from the one marker item, read no Order item (11.3).
      const changedAt = await adapter.getOrdersChangedAt(slug)
      if (changedAt !== undefined && changedAt <= since) {
        return {
          status: 200,
          body: OrdersPollResponseSchema.parse({ orders: [], serverTime: now().toISOString() }),
        }
      }
    }
    const orders = await adapter.listOrders(slug, since)
    return {
      status: 200,
      body: OrdersPollResponseSchema.parse({
        orders: orders.map(toPublicOrder),
        serverTime: now().toISOString(),
      }),
    }
  }

  async function changeStatus(
    slug: string,
    ownerToken: string | undefined,
    orderId: string,
    rawBody: unknown,
  ): Promise<ServiceResult> {
    const shop = await authorize(slug, ownerToken)
    if (!shop) return UNAUTHORIZED
    if (!OrderIdSchema.safeParse(orderId).success) return NOT_FOUND
    const parsed = parseBody(rawBody, BODY_LIMITS.statusUpdate, StatusUpdateRequestSchema)
    if (!parsed.ok) return parsed.result
    const requested = parsed.value.status

    const current = await adapter.getOrder(slug, orderId)
    if (!current) return NOT_FOUND
    if (requested === current.status) return { status: 200, body: toPublicOrder(current) }
    const conflict = (o: StoredOrder): ServiceResult => ({
      status: 409,
      body: ConflictResponseSchema.parse({ error: 'conflict', order: toPublicOrder(o) }),
    })
    if (!isAllowedTransition(current.status, requested)) return conflict(current)

    const written = await adapter.conditionalUpdateStatus(
      slug,
      orderId,
      current.status,
      requested,
      now().toISOString(),
    )
    if (written.ok) {
      await adapter.touchOrdersChangedAt(slug, written.order.updatedAt)
      return { status: 200, body: toPublicOrder(written.order) }
    }
    const latest = await adapter.getOrder(slug, orderId)
    return latest ? conflict(latest) : NOT_FOUND
  }

  return {
    publish,
    update,
    unpublish,
    getPublicStorefront,
    getCopyPayload,
    createOrder,
    getOrder,
    pollOrders,
    changeStatus,
  }
}

export type StorefrontService = ReturnType<typeof createStorefrontService>
