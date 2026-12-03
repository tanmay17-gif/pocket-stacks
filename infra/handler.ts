import { z } from 'zod'
import { MAX_REPAIR_ERRORS, MAX_REPAIR_ERROR_LENGTH, MAX_REPAIR_OUTPUT_LENGTH } from '../src/ai/repair.js'
import { stripImageIds } from '../src/ai/requestShape.js'
import { StackSchema } from '../src/schema/stack.js'
import { buildSystemPrompt } from './promptFormat.js'
import type { AIRequestBody } from './types.js'

// ---------------------------------------------------------------------------
// Request schema (DS-LAMBDA)
// ---------------------------------------------------------------------------

/** Sent only on the repair attempt: the answer that failed validation and why. */
const RepairSchema = z.object({
  previousOutput: z.string().max(MAX_REPAIR_OUTPUT_LENGTH),
  errors: z.array(z.string().max(MAX_REPAIR_ERROR_LENGTH)).max(MAX_REPAIR_ERRORS),
})

export const AIRequestBodySchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'),
    message: z.string().min(1).max(2000),
    stack: StackSchema.optional(),
    repair: RepairSchema.optional(),
  }),
  z.object({
    mode: z.literal('edit'),
    message: z.string().min(1).max(2000),
    stack: StackSchema, // required for edit
    repair: RepairSchema.optional(),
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
  /** Set on binary responses (product photos); `body` is then base64. */
  isBase64Encoded?: boolean
}

// ---------------------------------------------------------------------------
// Prompts (DS-LAMBDA). The format description lives in promptFormat.ts.
// ---------------------------------------------------------------------------

export { buildSystemPrompt }

/**
 * Combines the user message with the stack structure. Never includes records. In a repair attempt it also
 * carries the invalid answer and the validation errors so the model can correct exactly those.
 */
export function buildUserContent(body: AIRequestBody): string {
  const parts: string[] = [body.message]
  if (body.mode === 'edit') parts.push(`Current stack JSON:\n${JSON.stringify(stripImageIds(body.stack))}`)
  if (body.repair) {
    parts.push(
      [
        'REPAIR: your previous answer to this request failed validation.',
        `Previous answer:\n${body.repair.previousOutput}`,
        `Validation errors:\n${body.repair.errors.map((e) => `- ${e}`).join('\n')}`,
        'Return the complete corrected JSON in the required format. Fix every error. Output only the JSON.',
      ].join('\n\n'),
    )
  }
  return parts.join('\n\n')
}

// ---------------------------------------------------------------------------
// Google Gemini (REST, called with fetch; no SDK)
// ---------------------------------------------------------------------------

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
/** All attempts together stay under this, so the Lambda (30 s) can still answer. */
export const GEMINI_TOTAL_BUDGET_MS = 24_000
/** One first try plus up to 3 retries on HTTP 500 or 503. */
export const GEMINI_MAX_ATTEMPTS = 4
/** A retry is only started when at least this much of the budget is left after the wait. */
const MIN_ATTEMPT_MS = 3_000
/** Wait before retry number n (1-based): 0.5 s, 1 s, 2 s. */
export const geminiBackoffMs = (retry: number): number => 500 * 2 ** (retry - 1)

/** Gemini answered 429: the free-tier rate or daily quota is used up. Carries no request data. */
export class GeminiRateLimitError extends Error {
  constructor() {
    super('Gemini rate limit reached')
    this.name = 'GeminiRateLimitError'
  }
}

/** Gemini answered with a status. Only the number is kept, never the body. */
export class GeminiHttpError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`Gemini request failed (${status})`)
    this.name = 'GeminiHttpError'
    this.status = status
  }
}

/** True when both Gemini settings are present. The key is read here and nowhere else is it logged. */
export function isAiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim() && env.GEMINI_MODEL_ID?.trim())
}

export interface InvokeOptions {
  /** Test hooks. */
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

async function callGemini(
  apiKey: string,
  modelId: string,
  systemPrompt: string,
  userContent: string,
  timeoutMs: number,
): Promise<string> {
  const response = await fetch(`${GEMINI_BASE_URL}/${encodeURIComponent(modelId)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8192 },
    }),
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
  })

  if (response.status === 429) throw new GeminiRateLimitError()
  if (!response.ok) throw new GeminiHttpError(response.status)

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

/**
 * Calls Gemini generateContent and returns the raw JSON text. HTTP 500 and 503 are retried up to 3 times
 * with 0.5 s, 1 s and 2 s waits, and everything (waits and calls) stays inside GEMINI_TOTAL_BUDGET_MS.
 * The last attempt uses GEMINI_FALLBACK_MODEL_ID when it is set. Throws GeminiRateLimitError on HTTP 429
 * (never retried) and a plain Error on any other failure. The key goes in a header (never the URL) and no
 * error message ever includes the request, the response body or the key.
 */
export async function invokeModel(
  systemPrompt: string,
  userContent: string,
  options: InvokeOptions = {},
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  const primary = process.env.GEMINI_MODEL_ID?.trim()
  if (!apiKey || !primary) throw new Error('Gemini is not configured')
  const fallback = process.env.GEMINI_FALLBACK_MODEL_ID?.trim() || undefined
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const deadline = now() + GEMINI_TOTAL_BUDGET_MS

  /** True when no retry can follow attempt `n`, given the time left. */
  const isLast = (n: number): boolean =>
    n >= GEMINI_MAX_ATTEMPTS || deadline - now() - geminiBackoffMs(n) < MIN_ATTEMPT_MS

  for (let attempt = 1; ; attempt++) {
    const last = isLast(attempt)
    const useFallback = last && fallback !== undefined && attempt > 1
    try {
      return await callGemini(apiKey, useFallback ? fallback : primary, systemPrompt, userContent, deadline - now())
    } catch (err) {
      const retryable = err instanceof GeminiHttpError && (err.status === 500 || err.status === 503)
      // No retry when it is the last attempt, or when the wait would leave too little time to be useful.
      if (!retryable || last || deadline - now() - geminiBackoffMs(attempt) < MIN_ATTEMPT_MS) throw err
      await sleep(geminiBackoffMs(attempt))
    }
  }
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
