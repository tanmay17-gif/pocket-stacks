/**
 * Storefront HTTP client shared by the owner app and the customer page.
 * A transport sends raw requests (HTTP in production, Local_Dev_API in dev builds). This module maps
 * statuses to typed errors and validates every response with Zod (Requirement 10.3).
 */
import { z, type ZodType } from 'zod'
import type { Storefront } from '../../schema/stack'
import {
  ConflictResponseSchema,
  ErrorResponseSchema,
  OrderSchema,
  OrdersPollResponseSchema,
  PublicStorefrontResponseSchema,
  PublishResponseSchema,
  UpdateResponseSchema,
  type Order,
  type OrderCreateRequest,
  type OrdersPollResponse,
  type OrderStatus,
  type PublishResponse,
} from './contract'

export interface ApiRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** Path with an optional query string, for example `/storefronts/abc/orders?since=...`. */
  path: string
  /** Raw JSON text, so size limits apply to the same bytes on every transport. */
  body?: string
  /** Raw bytes for the photo PUT. Sent with `contentType`; HTTP transports must not JSON-encode it. */
  bodyBytes?: Uint8Array
  contentType?: string
  ownerToken?: string
  /** Anonymous per-device id, sent only with publish. The server stores a hash of it. */
  deviceToken?: string
}

export interface ApiResponse {
  status: number
  body: unknown
}
/** One request in, one response out. HTTP and the Local_Dev_API both implement it. */
export type StorefrontApi = (req: ApiRequest) => Promise<ApiResponse>

export class StorefrontApiError extends Error {
  readonly status: number
  /** Stable server error code, when the server sent one. */
  readonly code: string | undefined
  readonly fields: string[] | undefined
  readonly productId: string | undefined
  constructor(
    message: string,
    status: number,
    extra: { code?: string; fields?: string[]; productId?: string } = {},
  ) {
    super(message)
    this.name = new.target.name
    this.status = status
    this.code = extra.code
    this.fields = extra.fields
    this.productId = extra.productId
  }
}
export class UnauthorizedError extends StorefrontApiError {}
export class ShopNotFoundError extends StorefrontApiError {}
export class CopyNotAllowedError extends StorefrontApiError {}
export class RateLimitedError extends StorefrontApiError {}
export class PayloadTooLargeError extends StorefrontApiError {}
export class ConflictError extends StorefrontApiError {
  readonly order: Order
  constructor(order: Order) {
    super('conflict', 409, { code: 'conflict' })
    this.order = order
  }
}

// ---------------------------------------------------------------------------
// Transport selection
// ---------------------------------------------------------------------------

/** True only in non-production builds started with `VITE_LOCAL_DEV=1`. See vite.config.ts. */
export function isLocalDevMode(): boolean {
  return import.meta.env.VITE_LOCAL_DEV === '1'
}

/** Base URL of the Storefront_API, without a trailing slash. Empty when not configured. */
export function getApiBaseUrl(): string {
  const url = (import.meta.env.VITE_STOREFRONT_API_URL as string | undefined) ?? ''
  return url.replace(/\/+$/, '')
}

export function createHttpTransport(baseUrl: string, fetchImpl: typeof fetch = fetch): StorefrontApi {
  return async (req) => {
    const headers: Record<string, string> = {}
    if (req.bodyBytes !== undefined) headers['content-type'] = req.contentType ?? 'application/octet-stream'
    else if (req.body !== undefined) headers['content-type'] = 'application/json'
    if (req.deviceToken) headers['x-device-token'] = req.deviceToken
    if (req.ownerToken) headers.authorization = `Bearer ${req.ownerToken}`
    let res: Response
    try {
      res = await fetchImpl(`${baseUrl}${req.path}`, { method: req.method, headers, body: (req.bodyBytes ?? req.body) as BodyInit | undefined })
    } catch {
      throw new StorefrontApiError('network', 0, { code: 'network' })
    }
    let body: unknown = undefined
    try {
      body = await res.json()
    } catch {
      body = undefined
    }
    return { status: res.status, body }
  }
}

let override: StorefrontApi | undefined
let resolved: Promise<StorefrontApi> | undefined

/** Replaces the transport (tests). Pass `undefined` to restore the build default. */
export function setStorefrontTransport(api: StorefrontApi | undefined): void {
  override = api
  resolved = undefined
}

function resolveTransport(): Promise<StorefrontApi> {
  if (override) return Promise.resolve(override)
  resolved ??= (async () => {
    // Static branch: the bundler replaces the condition with a constant and drops the import
    // from production output (Requirements 11.1, 11.6).
    if (import.meta.env.VITE_LOCAL_DEV === '1') {
      const mod = await import('../localDevApi')
      return mod.localDevApi
    }
    return createHttpTransport(getApiBaseUrl())
  })()
  return resolved
}

// ---------------------------------------------------------------------------
// Request helper
// ---------------------------------------------------------------------------

function throwForStatus(res: ApiResponse): never {
  const parsed = ErrorResponseSchema.safeParse(res.body)
  const extra = parsed.success
    ? { code: parsed.data.error, fields: parsed.data.fields, productId: parsed.data.productId }
    : {}
  const message = parsed.success ? parsed.data.error : `http_${res.status}`
  switch (res.status) {
    case 401:
      throw new UnauthorizedError(message, 401, extra)
    case 403:
      if (extra.code === 'copy_not_allowed') throw new CopyNotAllowedError(message, 403, extra)
      throw new StorefrontApiError(message, 403, extra)
    case 404:
      throw new ShopNotFoundError(message, 404, extra)
    case 409: {
      const conflict = ConflictResponseSchema.safeParse(res.body)
      if (conflict.success) throw new ConflictError(conflict.data.order)
      throw new StorefrontApiError(message, 409, extra)
    }
    case 413:
      throw new PayloadTooLargeError(message, 413, extra)
    case 429:
      throw new RateLimitedError(message, 429, extra)
    default:
      throw new StorefrontApiError(message, res.status, extra)
  }
}

async function call<T>(req: ApiRequest, schema: ZodType<T>): Promise<T> {
  const transport = await resolveTransport()
  const res = await transport(req)
  if (res.status < 200 || res.status > 299) throwForStatus(res)
  const parsed = schema.safeParse(res.body)
  if (!parsed.success) throw new StorefrontApiError('invalid_response', 502, { code: 'invalid_response' })
  return parsed.data
}

const seg = encodeURIComponent

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export function publish(storefront: Storefront, deviceToken?: string): Promise<PublishResponse> {
  return call(
    { method: 'POST', path: '/storefronts', body: JSON.stringify({ storefront }), deviceToken },
    PublishResponseSchema,
  )
}

export function updateStorefront(
  slug: string,
  ownerToken: string,
  storefront: Storefront,
): Promise<{ slug: string }> {
  return call(
    { method: 'PUT', path: `/storefronts/${seg(slug)}`, body: JSON.stringify({ storefront }), ownerToken },
    UpdateResponseSchema,
  )
}

export async function unpublish(slug: string, ownerToken: string): Promise<void> {
  await call({ method: 'DELETE', path: `/storefronts/${seg(slug)}`, ownerToken }, z.unknown())
}

export async function fetchPublicStorefront(
  slug: string,
): Promise<{ storefront: Storefront; closed: boolean }> {
  const res = await call({ method: 'GET', path: `/storefronts/${seg(slug)}` }, PublicStorefrontResponseSchema)
  return { storefront: res.storefront, closed: res.closed }
}

// Loose shape check only. `buildCopyStack` validates the full Stack before anything is saved.
const CopyPayloadResponseSchema = z.object({
  name: z.string(),
  version: z.number(),
  collections: z.record(z.string(), z.unknown()),
  cards: z.array(z.unknown()),
  questions: z.array(z.unknown()),
})

/** One GET for a Published_Shop copy. Returns the payload for `saveCopy`, which validates it. Throws `CopyNotAllowedError` on 403 (Requirement 13.17). */
export async function fetchCopyPayload(slug: string): Promise<unknown> {
  const res = await call({ method: 'GET', path: `/storefronts/${seg(slug)}/copy` }, CopyPayloadResponseSchema.passthrough())
  return res
}

/** Uploads one Photo_Blob with its own Content-Type and the Owner_Token (REQ-11.6). */
export async function uploadImage(
  slug: string,
  ownerToken: string,
  imageId: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  await call(
    { method: 'PUT', path: `/storefronts/${seg(slug)}/images/${seg(imageId)}`, bodyBytes: bytes, contentType, ownerToken },
    z.unknown(),
  )
}

export async function deleteImage(slug: string, ownerToken: string, imageId: string): Promise<void> {
  await call(
    { method: 'DELETE', path: `/storefronts/${seg(slug)}/images/${seg(imageId)}`, ownerToken },
    z.unknown(),
  )
}

const LocalDevImageSchema = z.object({ url: z.string().regex(/^data:image\/(webp|jpeg);base64,/) })

/**
 * Local_Dev_API only: the stand-in server returns a `data:` address in JSON instead of raw bytes.
 * Returns undefined when the photo is missing or the response has an unexpected shape.
 */
export async function fetchLocalDevImageAddress(slug: string, imageId: string): Promise<string | undefined> {
  try {
    const res = await call({ method: 'GET', path: `/storefronts/${seg(slug)}/images/${seg(imageId)}` }, LocalDevImageSchema)
    return res.url
  } catch {
    return undefined
  }
}

export function createOrder(slug: string, request: OrderCreateRequest): Promise<Order> {
  return call(
    { method: 'POST', path: `/storefronts/${seg(slug)}/orders`, body: JSON.stringify(request) },
    OrderSchema,
  )
}

export function fetchOrder(slug: string, orderId: string): Promise<Order> {
  return call({ method: 'GET', path: `/storefronts/${seg(slug)}/orders/${seg(orderId)}` }, OrderSchema)
}

export function pollOrders(slug: string, ownerToken: string, since?: string): Promise<OrdersPollResponse> {
  const query = since === undefined ? '' : `?since=${encodeURIComponent(since)}`
  return call(
    { method: 'GET', path: `/storefronts/${seg(slug)}/orders${query}`, ownerToken },
    OrdersPollResponseSchema,
  )
}

/** Throws `ConflictError` carrying the current order on HTTP 409 (Requirement 6.19). */
export function updateOrderStatus(
  slug: string,
  ownerToken: string,
  orderId: string,
  status: OrderStatus,
): Promise<Order> {
  return call(
    {
      method: 'PATCH',
      path: `/storefronts/${seg(slug)}/orders/${seg(orderId)}`,
      body: JSON.stringify({ status }),
      ownerToken,
    },
    OrderSchema,
  )
}
