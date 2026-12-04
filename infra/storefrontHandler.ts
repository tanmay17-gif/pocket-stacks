/**
 * Lambda entry for the Storefront API (HTTP API payload v2). Dispatches by method and path to the shared
 * storefront service over the DynamoDB adapter, and routes AI calls to ./handler.ts.
 *
 * Body limits are checked on the raw bytes before any JSON parsing (Requirements 9.18, 9.19, 10.4).
 * Logs hold only route template, status code, error code and counts. They never hold slugs, tokens,
 * hashes, IPs, customer data or prompt text (Requirements 3.11, 9.12, 9.13).
 */
import { z } from 'zod'
import {
  BODY_LIMITS,
  ConflictResponseSchema,
  ErrorResponseSchema,
} from '../src/storefront/api/contract'
import {
  createStorefrontService,
  type StorefrontService,
} from '../src/storefront/server/service'
import {
  deleteImage,
  getImage,
  putImage,
  type ImageServiceDeps,
} from '../src/storefront/server/images'
import { MAX_PHOTO_BYTES } from '../src/photos/constants'
import { DdbAdapter } from './server/ddbAdapter.js'
import { AIRequestBodySchema, handler as aiHandler, isAiConfigured, type LambdaResult } from './handler.js'

export interface HttpApiEvent {
  rawPath?: string
  body?: string | null
  isBase64Encoded?: boolean
  headers?: Record<string, string | undefined>
  queryStringParameters?: Record<string, string | undefined> | null
  httpMethod?: string
  path?: string
  requestContext?: { http?: { method?: string; sourceIp?: string; path?: string } }
}

const DEFAULT_AI_DAILY_CAP = 300
/** The AI edit request carries the whole stack, so its limit is larger than the storefront limits. */
const AI_BODY_LIMIT = 200 * 1024
const DAY_SECONDS = 24 * 60 * 60

/** The part of the adapter the handler needs beyond the service. */
export interface AiQuota {
  incrementAiQuota(day: string, ttl: number): Promise<number>
}

export interface HandlerDeps {
  service: StorefrontService
  /** Image service dependencies (the same adapter). Image routes answer 404 when absent. */
  images?: ImageServiceDeps
  aiQuota: AiQuota
  ai: (event: HttpApiEvent) => Promise<LambdaResult>
  env: Record<string, string | undefined>
  now: () => Date
}

interface Routed {
  /** Route template used in logs and body-limit selection. */
  route: string
  limit: number | undefined
}

const SLUG_SEG = '([^/]+)'

/** Route table. Exported so tests can check the templates, methods and limits. */
export const ROUTE_TEMPLATES = [
  'POST /storefronts',
  'PUT /storefronts/:slug',
  'DELETE /storefronts/:slug',
  'GET /storefronts/:slug',
  'GET /storefronts/:slug/copy',
  'POST /storefronts/:slug/orders',
  'GET /storefronts/:slug/orders',
  'GET /storefronts/:slug/orders/:orderId',
  'PATCH /storefronts/:slug/orders/:orderId',
  'PUT /storefronts/:slug/images/:imageId',
  'DELETE /storefronts/:slug/images/:imageId',
  'GET /storefronts/:slug/images/:imageId',
] as const

export function matchRoute(method: string, path: string): { routed: Routed; params: string[] } | undefined {
  const table: { method: string; re: RegExp; route: string; limit: number | undefined }[] = [
    { method: 'POST', re: /^\/storefronts$/, route: 'POST /storefronts', limit: BODY_LIMITS.publish },
    { method: 'PUT', re: new RegExp(`^/storefronts/${SLUG_SEG}$`), route: 'PUT /storefronts/:slug', limit: BODY_LIMITS.publish },
    { method: 'DELETE', re: new RegExp(`^/storefronts/${SLUG_SEG}$`), route: 'DELETE /storefronts/:slug', limit: BODY_LIMITS.other },
    { method: 'GET', re: new RegExp(`^/storefronts/${SLUG_SEG}$`), route: 'GET /storefronts/:slug', limit: BODY_LIMITS.other },
    { method: 'GET', re: new RegExp(`^/storefronts/${SLUG_SEG}/copy$`), route: 'GET /storefronts/:slug/copy', limit: BODY_LIMITS.other },
    { method: 'POST', re: new RegExp(`^/storefronts/${SLUG_SEG}/orders$`), route: 'POST /storefronts/:slug/orders', limit: BODY_LIMITS.orderCreate },
    { method: 'GET', re: new RegExp(`^/storefronts/${SLUG_SEG}/orders$`), route: 'GET /storefronts/:slug/orders', limit: BODY_LIMITS.other },
    { method: 'GET', re: new RegExp(`^/storefronts/${SLUG_SEG}/orders/${SLUG_SEG}$`), route: 'GET /storefronts/:slug/orders/:orderId', limit: BODY_LIMITS.other },
    { method: 'PATCH', re: new RegExp(`^/storefronts/${SLUG_SEG}/orders/${SLUG_SEG}$`), route: 'PATCH /storefronts/:slug/orders/:orderId', limit: BODY_LIMITS.statusUpdate },
    { method: 'PUT', re: new RegExp(`^/storefronts/${SLUG_SEG}/images/${SLUG_SEG}$`), route: 'PUT /storefronts/:slug/images/:imageId', limit: MAX_PHOTO_BYTES },
    { method: 'DELETE', re: new RegExp(`^/storefronts/${SLUG_SEG}/images/${SLUG_SEG}$`), route: 'DELETE /storefronts/:slug/images/:imageId', limit: BODY_LIMITS.other },
    { method: 'GET', re: new RegExp(`^/storefronts/${SLUG_SEG}/images/${SLUG_SEG}$`), route: 'GET /storefronts/:slug/images/:imageId', limit: BODY_LIMITS.other },
  ]
  for (const r of table) {
    if (r.method !== method) continue
    const m = r.re.exec(path)
    if (!m) continue
    let params: string[]
    try {
      params = m.slice(1).map((p) => decodeURIComponent(p))
    } catch {
      return undefined
    }
    return { routed: { route: r.route, limit: r.limit }, params }
  }
  return undefined
}

function getHeader(event: HttpApiEvent, name: string): string | undefined {
  const lower = name.toLowerCase()
  for (const [k, v] of Object.entries(event.headers ?? {})) {
    if (k.toLowerCase() === lower) return v
  }
  return undefined
}

/** Owner token from `Authorization: Bearer <token>`, or `X-Owner-Token`. */
function ownerTokenOf(event: HttpApiEvent): string | undefined {
  const auth = getHeader(event, 'authorization')
  if (auth) {
    const m = /^Bearer\s+(\S+)$/i.exec(auth)
    if (m) return m[1]
  }
  return getHeader(event, 'x-owner-token')
}

function corsHeaders(env: Record<string, string | undefined>): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? '',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Device-Token, X-Owner-Token',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
  }
}

function json(
  env: Record<string, string | undefined>,
  statusCode: number,
  body: unknown,
): LambdaResult {
  return { statusCode, headers: corsHeaders(env), body: JSON.stringify(body) }
}

/** Log line: route template, status, optional error code and count. Nothing else. */
function log(route: string, statusCode: number, extra: { error?: string; count?: number } = {}): void {
  console.log(JSON.stringify({ route, statusCode, ...extra }))
}

/** Raw request body as text plus its byte length. Base64 bodies are decoded first. */
function rawBodyOf(event: HttpApiEvent): { text: string; bytes: number } | undefined {
  if (event.body === undefined || event.body === null || event.body === '') return undefined
  if (event.isBase64Encoded) {
    const buf = Buffer.from(event.body, 'base64')
    return { text: buf.toString('utf8'), bytes: buf.length }
  }
  return { text: event.body, bytes: Buffer.byteLength(event.body, 'utf8') }
}

/** Raw request body bytes. Base64 bodies are decoded; plain bodies are taken as UTF-8. */
export function rawBytesOf(event: HttpApiEvent): Uint8Array {
  if (event.body === undefined || event.body === null || event.body === '') return new Uint8Array(0)
  const buf = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64')
    : Buffer.from(event.body, 'utf8')
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.length)
}

/** Binary photo response: body is base64 with `isBase64Encoded`; empty for 304 and 404. */
export function binaryResult(
  env: Record<string, string | undefined>,
  statusCode: number,
  headers: Record<string, string>,
  bytes: Uint8Array | undefined,
): LambdaResult {
  const { 'Content-Type': _json, ...cors } = corsHeaders(env)
  if (statusCode === 200 && bytes) {
    return {
      statusCode,
      headers: { ...cors, ...headers },
      body: Buffer.from(bytes).toString('base64'),
      isBase64Encoded: true,
    }
  }
  return { statusCode, headers: { ...cors, ...headers }, body: '' }
}

/**
 * Every response is checked before it is sent (Requirement 10.2). Error bodies must match the error
 * schema (field names only) or the conflict schema; anything else becomes a bare internal error.
 */
function validateOutgoing(status: number, body: unknown): { status: number; body: unknown } {
  if (status >= 200 && status < 300) return { status, body }
  if (status === 409 && ConflictResponseSchema.safeParse(body).success) return { status, body }
  if (ErrorResponseSchema.safeParse(body).success) return { status, body }
  return { status: 500, body: { error: 'internal' } }
}

export function createHandler(deps: HandlerDeps) {
  const { service, env } = deps

  async function handleAi(event: HttpApiEvent): Promise<LambdaResult> {
    const route = 'POST /ai'
    const raw = rawBodyOf(event)
    if (raw && raw.bytes > AI_BODY_LIMIT) {
      log(route, 413, { error: 'payload_too_large' })
      return json(env, 413, { error: 'payload_too_large' })
    }
    // Daily cap applies only to well-formed requests on a configured route.
    if (raw && isAiConfigured(env)) {
      let valid = false
      try {
        valid = AIRequestBodySchema.safeParse(JSON.parse(raw.text)).success
      } catch {
        valid = false
      }
      if (valid) {
        const cap = Number(env.AI_DAILY_CAP) > 0 ? Number(env.AI_DAILY_CAP) : DEFAULT_AI_DAILY_CAP
        const nowDate = deps.now()
        const day = nowDate.toISOString().slice(0, 10)
        const ttl = Math.floor(nowDate.getTime() / 1000) + 2 * DAY_SECONDS
        const count = await deps.aiQuota.incrementAiQuota(day, ttl)
        if (count > cap) {
          log(route, 429, { error: 'ai_daily_cap', count })
          return json(env, 429, { error: 'ai_daily_cap' })
        }
      }
    }
    const result = await deps.ai(event)
    return { ...result, headers: { ...result.headers, ...corsHeaders(env) } }
  }

  async function handleImage(
    event: HttpApiEvent,
    route: string,
    params: string[],
    token: string | undefined,
    ip: string,
  ): Promise<LambdaResult> {
    const images = deps.images
    if (!images) {
      log(route, 404, { error: 'not_found' })
      return json(env, 404, { error: 'not_found' })
    }
    const [slug, imageId] = params as [string, string]
    if (route.startsWith('GET')) {
      const r = await getImage(images, slug, imageId, getHeader(event, 'if-none-match'))
      log(route, r.status)
      return binaryResult(env, r.status, r.headers, r.body)
    }
    let result: { status: number; body: unknown }
    if (route.startsWith('PUT')) {
      const contentType = getHeader(event, 'content-type') ?? ''
      result = await putImage(images, slug, imageId, token, contentType, rawBytesOf(event), ip)
    } else {
      result = await deleteImage(images, slug, imageId, token, ip)
    }
    const out = validateOutgoing(result.status, result.body)
    const errorCode = out.status >= 400 ? errorCodeOf(out.body) : undefined
    log(route, out.status, errorCode ? { error: errorCode } : {})
    return json(env, out.status, out.body)
  }

  return async function handle(event: HttpApiEvent): Promise<LambdaResult> {
    const method = (event.requestContext?.http?.method ?? event.httpMethod ?? '').toUpperCase()
    const rawPath = event.rawPath ?? event.requestContext?.http?.path ?? event.path ?? '/'
    const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath

    try {
      if (method === 'OPTIONS') {
        log('OPTIONS', 204)
        return { statusCode: 204, headers: corsHeaders(env), body: '' }
      }

      if (method === 'POST' && (path === '/ai' || path === '/')) return await handleAi(event)

      const match = matchRoute(method, path)
      if (!match) {
        log('unmatched', 404, { error: 'not_found' })
        return json(env, 404, { error: 'not_found' })
      }
      const { routed, params } = match

      // Body limit on raw bytes, before any JSON parsing.
      const raw = rawBodyOf(event)
      if (raw && routed.limit !== undefined && raw.bytes > routed.limit) {
        log(routed.route, 413, { error: 'payload_too_large' })
        return json(env, 413, { error: 'payload_too_large' })
      }
      const body = raw?.text
      const token = ownerTokenOf(event)
      const ip = event.requestContext?.http?.sourceIp ?? 'unknown'
      const [a, b] = params

      if (routed.route.includes('/images/')) {
        return await handleImage(event, routed.route, params, token, ip)
      }

      let result: { status: number; body: unknown }
      switch (routed.route) {
        case 'POST /storefronts':
          result = await service.publish(body, ip, getHeader(event, 'x-device-token'))
          break
        case 'PUT /storefronts/:slug':
          result = await service.update(a!, token, body)
          break
        case 'DELETE /storefronts/:slug':
          result = await service.unpublish(a!, token)
          break
        case 'GET /storefronts/:slug':
          result = await service.getPublicStorefront(a!)
          break
        case 'GET /storefronts/:slug/copy':
          result = await service.getCopyPayload(a!)
          break
        case 'POST /storefronts/:slug/orders':
          result = await service.createOrder(a!, body, ip)
          break
        case 'GET /storefronts/:slug/orders':
          result = await service.pollOrders(a!, token, { ...(event.queryStringParameters ?? {}) })
          break
        case 'GET /storefronts/:slug/orders/:orderId':
          result = await service.getOrder(a!, b!)
          break
        default:
          result = await service.changeStatus(a!, token, b!, body)
          break
      }

      const out = validateOutgoing(result.status, result.body)
      const errorCode = out.status >= 400 ? errorCodeOf(out.body) : undefined
      const count = countOf(out.body)
      log(routed.route, out.status, {
        ...(errorCode ? { error: errorCode } : {}),
        ...(count !== undefined ? { count } : {}),
      })
      return json(env, out.status, out.body)
    } catch {
      // No error message or stack: those could carry request data.
      log('internal', 500, { error: 'internal' })
      return json(env, 500, { error: 'internal' })
    }
  }
}

function errorCodeOf(body: unknown): string | undefined {
  const parsed = z.object({ error: z.string() }).safeParse(body)
  return parsed.success ? parsed.data.error : undefined
}

function countOf(body: unknown): number | undefined {
  const parsed = z.object({ orders: z.array(z.unknown()) }).safeParse(body)
  return parsed.success ? parsed.data.orders.length : undefined
}

// ---------------------------------------------------------------------------
// Lambda entry. Built on first use so importing this module has no side effects.
// ---------------------------------------------------------------------------

let cached: ((event: HttpApiEvent) => Promise<LambdaResult>) | undefined

export async function handler(event: HttpApiEvent): Promise<LambdaResult> {
  if (!cached) {
    const table = process.env.TABLE_NAME
    if (!table) {
      log('init', 500, { error: 'not_configured' })
      return json(process.env, 500, { error: 'internal' })
    }
    const adapter = new DdbAdapter(table)
    const origin = process.env.ALLOWED_ORIGIN
    cached = createHandler({
      images: { adapter },
      service: createStorefrontService(adapter, {
        ...(origin ? { publicBaseUrl: `${origin}/` } : {}),
        ...(Number(process.env.MAX_LIVE_SHOPS) > 0 ? { maxLiveShops: Number(process.env.MAX_LIVE_SHOPS) } : {}),
      }),
      aiQuota: adapter,
      ai: (e) => aiHandler(e),
      env: process.env,
      now: () => new Date(),
    })
  }
  return cached(event)
}
