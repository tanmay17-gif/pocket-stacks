/**
 * Image service: PUT, DELETE and GET of one product photo, shared by the Lambda and the
 * Local_Dev_API. Transport-neutral and never logs (Requirement 12.16): callers log only the route
 * template, status, error code and counts. Every JSON body is validated with Zod (Requirement 12.17).
 */
import {
  ErrorResponseSchema,
  ImageIdSchema,
  ImageWriteResponseSchema,
  SlugSchema,
} from '../api/contract'
import { MAX_PHOTO_BYTES, PHOTO_MIME_TYPES } from '../../photos/constants'
import { matchesMagicBytes } from '../../photos/magicBytes'
import { ImageStorageFullError, type OrderStoreAdapter } from './adapter'
import {
  DEFAULT_IMAGE_IP_LIMIT,
  DEFAULT_IMAGE_SHOP_LIMIT,
  type RateLimit,
  type ServiceResult,
} from './service'
import { hashToken, toHex, verifyToken } from './token'

/** Photos per shop (Requirement 12.11). */
export const MAX_IMAGES_PER_SHOP = 50

export interface ImageServiceDeps {
  adapter: OrderStoreAdapter
  now?: () => Date
  ipLimit?: RateLimit
  shopLimit?: RateLimit
}

/** Result of the public read. `body` is raw bytes on 200 and absent otherwise. */
export interface ImageReadResult {
  status: number
  headers: Record<string, string>
  body?: Uint8Array
}

const NO_STORE = 'no-store'

function fail(status: number, error: string): ServiceResult {
  return { status, body: ErrorResponseSchema.parse({ error }) }
}

const UNAUTHORIZED = (): ServiceResult => fail(401, 'unauthorized')

/** True when the request is within the limit. Raw IPs are hashed before they become keys. */
async function withinLimit(
  deps: ImageServiceDeps,
  scope: string,
  subject: string,
  limit: RateLimit,
): Promise<boolean> {
  const nowSec = Math.floor((deps.now?.() ?? new Date()).getTime() / 1000)
  const windowKey = String(Math.floor(nowSec / limit.windowSeconds))
  const count = await deps.adapter.incrementCounter(
    `${scope}#${subject}`,
    windowKey,
    nowSec + limit.windowSeconds * 2,
  )
  return count <= limit.max
}

/** Both limits are always counted so one scope cannot hide the other. */
async function writeAllowed(deps: ImageServiceDeps, slug: string, clientIp: string): Promise<boolean> {
  const ip = await withinLimit(
    deps,
    'image-ip',
    await hashToken(clientIp),
    deps.ipLimit ?? DEFAULT_IMAGE_IP_LIMIT,
  )
  const shop = await withinLimit(deps, 'image-shop', slug, deps.shopLimit ?? DEFAULT_IMAGE_SHOP_LIMIT)
  return ip && shop
}

/**
 * Owner check. Missing shop, missing token and wrong token are indistinguishable. Hashing runs even
 * when the shop is missing to keep the work similar (Requirements 12.2, 12.3).
 */
async function authorize(deps: ImageServiceDeps, slug: string, ownerToken: string | undefined) {
  const shop = await deps.adapter.getStorefront(slug)
  const valid = await verifyToken(ownerToken, shop?.tokenHash ?? '0'.repeat(64))
  return shop && valid ? shop : undefined
}

/** Media type without parameters, lowercased. */
function baseMediaType(contentType: string): string {
  return contentType.split(';')[0]?.trim().toLowerCase() ?? ''
}

export async function putImage(
  deps: ImageServiceDeps,
  slug: string,
  imageId: string,
  ownerToken: string | undefined,
  contentType: string,
  bytes: Uint8Array,
  clientIp: string,
): Promise<ServiceResult> {
  // 1. Path parameters.
  if (!SlugSchema.safeParse(slug).success || !ImageIdSchema.safeParse(imageId).success) {
    return fail(400, 'validation')
  }
  // 2. Rate limits, before any body work.
  if (!(await writeAllowed(deps, slug, clientIp))) return fail(429, 'rate_limited')
  // 3. Raw byte size (Requirements 12.8, 12.9).
  if (bytes.byteLength === 0) return fail(400, 'validation')
  if (bytes.byteLength > MAX_PHOTO_BYTES) return fail(413, 'payload_too_large')
  // 4. Content-Type.
  const mimeType = baseMediaType(contentType)
  if (!(PHOTO_MIME_TYPES as readonly string[]).includes(mimeType)) {
    return fail(415, 'unsupported_media_type')
  }
  // 5. Magic bytes.
  if (!matchesMagicBytes(bytes, mimeType)) return fail(400, 'validation')
  // 6. Owner token. One identical 401 for every failure.
  const shop = await authorize(deps, slug, ownerToken)
  if (!shop) return UNAUTHORIZED()
  if (shop.closed) return fail(404, 'shop_closed')
  // 7. Photo cap. Replacing an existing Image_Id never adds a photo (Requirement 12.13).
  const existing = await deps.adapter.getImageItem(slug, imageId)
  if (!existing && (await deps.adapter.countImageItems(slug)) >= MAX_IMAGES_PER_SHOP) {
    return fail(409, 'limit_reached')
  }
  try {
    await deps.adapter.putImageItem(slug, imageId, {
      bytes: bytes.slice(),
      mimeType,
      byteSize: bytes.byteLength,
      createdAt: (deps.now?.() ?? new Date()).toISOString(),
    })
  } catch (e) {
    if (e instanceof ImageStorageFullError) return fail(409, 'limit_reached')
    throw e
  }
  return { status: 200, body: ImageWriteResponseSchema.parse({ imageId }) }
}

export async function deleteImage(
  deps: ImageServiceDeps,
  slug: string,
  imageId: string,
  ownerToken: string | undefined,
  clientIp: string,
): Promise<ServiceResult> {
  if (!SlugSchema.safeParse(slug).success || !ImageIdSchema.safeParse(imageId).success) {
    return fail(400, 'validation')
  }
  if (!(await writeAllowed(deps, slug, clientIp))) return fail(429, 'rate_limited')
  const shop = await authorize(deps, slug, ownerToken)
  if (!shop) return UNAUTHORIZED()
  await deps.adapter.deleteImageItem(slug, imageId) // succeeds when missing (Requirement 12.15)
  return { status: 200, body: ImageWriteResponseSchema.parse({ imageId }) }
}

function notFoundRead(): ImageReadResult {
  return { status: 404, headers: { 'Cache-Control': NO_STORE } }
}

/** Strips the weak prefix and quotes so `W/"abc"`, `"abc"` and `abc` compare equal. */
function normalizeEtag(tag: string): string {
  return tag.trim().replace(/^W\//, '').replace(/^"|"$/g, '')
}

function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (!header) return false
  return header.split(',').some((t) => t.trim() === '*' || normalizeEtag(t) === etag)
}

export async function getImage(
  deps: ImageServiceDeps,
  slug: string,
  imageId: string,
  ifNoneMatch: string | undefined,
): Promise<ImageReadResult> {
  if (!SlugSchema.safeParse(slug).success || !ImageIdSchema.safeParse(imageId).success) {
    return notFoundRead()
  }
  const shop = await deps.adapter.getStorefront(slug)
  if (!shop || shop.closed) return notFoundRead() // closed shop serves no photo (Requirement 13.6)
  const item = await deps.adapter.getImageItem(slug, imageId)
  if (!item) return notFoundRead()

  const digest = await globalThis.crypto.subtle.digest('SHA-256', item.bytes.slice())
  const etag = toHex(new Uint8Array(digest))
  const headers: Record<string, string> = {
    'Cache-Control': 'public, max-age=86400',
    ETag: `"${etag}"`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
  }
  if (matchesIfNoneMatch(ifNoneMatch, etag)) return { status: 304, headers }
  return { status: 200, headers: { ...headers, 'Content-Type': item.mimeType }, body: item.bytes }
}
