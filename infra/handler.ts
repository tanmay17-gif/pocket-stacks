import { z } from 'zod'
import { StackSchema } from '../src/schema/stack.js'
import type { AIRequestBody } from './types.js'

// ---------------------------------------------------------------------------
// Request schema (DS-LAMBDA)
// ---------------------------------------------------------------------------

export const AIRequestBodySchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'),
    message: z.string().min(1).max(2000),
    stack: StackSchema.optional(),
  }),
  z.object({
    mode: z.literal('edit'),
    message: z.string().min(1).max(2000),
    stack: StackSchema, // required for edit
  }),
])

// ---------------------------------------------------------------------------
// Minimal API Gateway (HTTP API / REST proxy) event + result shapes
// ---------------------------------------------------------------------------

export interface LambdaEvent {
  body?: string | null
  isBase64Encoded?: boolean
  headers?: Record<string, string | undefined>
  httpMethod?: string
  requestContext?: { http?: { method?: string } }
}

export interface LambdaResult {
  statusCode: number
  headers: Record<string, string>
  body: string
}

// ---------------------------------------------------------------------------
// Prompts (DS-LAMBDA)
// ---------------------------------------------------------------------------

const PATCH_TYPES =
  'addField, removeField, renameCard, addComponent, updateComponent, setFormula, addQuestion, setStorefront, updateProduct'

const STOREFRONT_SHAPE =
  'Optional "storefront": { shopName, tagline?, themeId, currency (3 letters), whatsapp, products: up to 50 of ' +
  '{ id (unique), name, description, priceMinorUnits (non-negative integer, e.g. paise or cents), category, emoji? (max 16 characters), available (boolean) } }.'

export function buildSystemPrompt(mode: 'create' | 'edit'): string {
  if (mode === 'create') {
    return [
      'You are the stack builder for Pocket Stacks, an app where users build small personal apps called stacks.',
      "Create a new stack from the user's description.",
      'Respond with a single valid JSON object that matches the Stack shape (name, cards, and their components).',
      `If the user describes a shop with products to sell, also include a storefront. ${STOREFRONT_SHAPE}`,
      'Output only the JSON object. No markdown, no code fences, no commentary.',
    ].join('\n')
  }
  return [
    'You are the stack editor for Pocket Stacks, an app where users build small personal apps called stacks.',
    "You receive the user's change request and the current stack as JSON. Apply the request as a list of patch operations.",
    'Respond with a single JSON array of patch objects, in the order they should be applied.',
    `Each patch has a "type" (one of: ${PATCH_TYPES}) plus that type's fields, and an "inverse" field holding the patch that exactly undoes it.`,
    `Use setStorefront ({ storefront, previous }) to add, replace or remove the whole storefront, and updateProduct ({ productId, product, previous }) to change one product. Storefront shape: ${STOREFRONT_SHAPE}`,
    'Output only the JSON array. No markdown, no code fences, no commentary.',
  ].join('\n')
}

/** Combines the user message with the stack structure. Never includes records. */
export function buildUserContent(body: AIRequestBody): string {
  if (body.mode === 'edit') {
    return `${body.message}\n\nCurrent stack JSON:\n${JSON.stringify(body.stack)}`
  }
  return body.message
}

// ---------------------------------------------------------------------------
// Google Gemini (REST, called with fetch; no SDK)
// ---------------------------------------------------------------------------

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
const GEMINI_TIMEOUT_MS = 25_000

/** Gemini answered 429: the free-tier rate or daily quota is used up. Carries no request data. */
export class GeminiRateLimitError extends Error {
  constructor() {
    super('Gemini rate limit reached')
    this.name = 'GeminiRateLimitError'
  }
}

/** True when both Gemini settings are present. The key is read here and nowhere else is it logged. */
export function isAiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim() && env.GEMINI_MODEL_ID?.trim())
}

/**
 * Calls Gemini generateContent and returns the raw JSON text. Throws GeminiRateLimitError on HTTP 429
 * and a plain Error on any other failure. The key goes in a header (never the URL) and no error message
 * ever includes the request, the response body or the key.
 */
export async function invokeModel(systemPrompt: string, userContent: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  const modelId = process.env.GEMINI_MODEL_ID?.trim()
  if (!apiKey || !modelId) throw new Error('Gemini is not configured')

  const response = await fetch(`${GEMINI_BASE_URL}/${encodeURIComponent(modelId)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8192 },
    }),
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
  })

  if (response.status === 429) throw new GeminiRateLimitError()
  if (!response.ok) throw new Error(`Gemini request failed (${response.status})`)

  const decoded = (await response.json()) as {
    candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[]
  }
  const candidate = decoded.candidates?.[0]
  if (candidate?.finishReason === 'MAX_TOKENS') throw new Error('Model output was cut off')
  const text = candidate?.content?.parts
    ?.map((p) => p.text)
    .filter((t): t is string => typeof t === 'string')
    .join('')
  if (!text) throw new Error('Unexpected model response shape')
  return text
}

// ---------------------------------------------------------------------------
// Rate limiting (REQ-1.7)
// In-memory sliding window per warm container. Nothing is persisted (REQ-1.5).
// ---------------------------------------------------------------------------

const RATE_LIMIT_MAX = 10
const RATE_LIMIT_WINDOW_MS = 60_000
const hits = new Map<string, number[]>()

export function checkRateLimit(
  token: string,
  now: number = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  const recent = (hits.get(token) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS)
  if (recent.length >= RATE_LIMIT_MAX) {
    hits.set(token, recent)
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((recent[0]! + RATE_LIMIT_WINDOW_MS - now) / 1000),
    )
    return { allowed: false, retryAfterSeconds }
  }
  recent.push(now)
  hits.set(token, recent)
  return { allowed: true, retryAfterSeconds: 0 }
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

function respond(
  statusCode: number,
  payload: string,
  extraHeaders: Record<string, string> = {},
): LambdaResult {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN ?? '',
      'Access-Control-Allow-Headers': 'Content-Type, X-Device-Token',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      ...extraHeaders,
    },
    body: payload,
  }
}

/** Logs only method, mode and statusCode (REQ-1.4, REQ-9.7). */
function log(method: string, mode: string, statusCode: number): void {
  console.log(JSON.stringify({ method, mode, statusCode }))
}

function finish(method: string, mode: string, result: LambdaResult): LambdaResult {
  log(method, mode, result.statusCode)
  return result
}

function getHeader(event: LambdaEvent, name: string): string | undefined {
  const lower = name.toLowerCase()
  for (const [k, v] of Object.entries(event.headers ?? {})) {
    if (k.toLowerCase() === lower) return v
  }
  return undefined
}

export async function handler(event: LambdaEvent): Promise<LambdaResult> {
  const method = event.requestContext?.http?.method ?? event.httpMethod ?? 'UNKNOWN'

  if (method === 'OPTIONS') return finish(method, 'none', respond(204, ''))

  // Parse and validate the request body.
  let parsed: z.infer<typeof AIRequestBodySchema>
  try {
    const rawBody = event.isBase64Encoded
      ? Buffer.from(event.body ?? '', 'base64').toString('utf8')
      : (event.body ?? '')
    const result = AIRequestBodySchema.safeParse(JSON.parse(rawBody))
    if (!result.success) {
      return finish(method, 'invalid', respond(400, JSON.stringify({ error: 'Invalid request body' })))
    }
    parsed = result.data
  } catch {
    return finish(method, 'invalid', respond(400, JSON.stringify({ error: 'Invalid request body' })))
  }
  const mode = parsed.mode

  if (!isAiConfigured()) {
    return finish(method, mode, respond(503, JSON.stringify({ error: 'ai_not_configured' })))
  }
  // Per-token rate limit.
  const token = getHeader(event, 'X-Device-Token')
  if (!token) {
    return finish(method, mode, respond(400, JSON.stringify({ error: 'Missing device token' })))
  }
  const limit = checkRateLimit(token)
  if (!limit.allowed) {
    return finish(
      method,
      mode,
      respond(429, JSON.stringify({ retryAfter: limit.retryAfterSeconds }), {
        'Retry-After': String(limit.retryAfterSeconds),
      }),
    )
  }

  // Call Gemini; return the raw model output as JSON.
  try {
    const text = await invokeModel(buildSystemPrompt(mode), buildUserContent(parsed as AIRequestBody))
    JSON.parse(text) // must be parseable; never forward malformed output (REQ-1.8)
    return finish(method, mode, respond(200, text))
  } catch (err) {
    if (err instanceof GeminiRateLimitError) {
      return finish(
        method,
        mode,
        respond(429, JSON.stringify({ error: 'ai_rate_limited', retryAfter: 60 }), { 'Retry-After': '60' }),
      )
    }
    return finish(method, mode, respond(502, JSON.stringify({ error: 'AI service unavailable' })))
  }
}
