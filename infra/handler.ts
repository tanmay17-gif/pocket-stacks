import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime'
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
  'addField, removeField, renameCard, addComponent, updateComponent, setFormula, addQuestion'

export function buildSystemPrompt(mode: 'create' | 'edit'): string {
  if (mode === 'create') {
    return [
      'You are the stack builder for Pocket Stacks, an app where users build small personal apps called stacks.',
      "Create a new stack from the user's description.",
      'Respond with a single valid JSON object that matches the Stack shape (name, cards, and their components).',
      'Output only the JSON object. No markdown, no code fences, no commentary.',
    ].join('\n')
  }
  return [
    'You are the stack editor for Pocket Stacks, an app where users build small personal apps called stacks.',
    "You receive the user's change request and the current stack as JSON. Apply the request as a list of patch operations.",
    'Respond with a single JSON array of patch objects, in the order they should be applied.',
    `Each patch has a "type" (one of: ${PATCH_TYPES}) plus that type's fields, and an "inverse" field holding the patch that exactly undoes it.`,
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
// Bedrock
// ---------------------------------------------------------------------------

const bedrock = new BedrockRuntimeClient({ region: process.env.AWS_REGION })

/** Invokes the model and returns its raw text output. Throws on any failure. */
export async function invokeModel(systemPrompt: string, userContent: string): Promise<string> {
  const modelId = process.env.BEDROCK_MODEL_ID
  if (!modelId) throw new Error('BEDROCK_MODEL_ID is not configured')

  const response = await bedrock.send(
    new InvokeModelCommand({
      modelId,
      contentType: 'application/json',
      accept: 'application/json',
      body: JSON.stringify({
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: 8192,
        system: systemPrompt,
        messages: [{ role: 'user', content: [{ type: 'text', text: userContent }] }],
      }),
    }),
  )

  const decoded: unknown = JSON.parse(new TextDecoder().decode(response.body))
  const content = (decoded as { content?: { type?: string; text?: string }[] }).content
  const text = content?.find((c) => c.type === 'text')?.text
  if (typeof text !== 'string') throw new Error('Unexpected model response shape')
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

  // Call Bedrock; return the raw model output as JSON.
  try {
    const text = await invokeModel(buildSystemPrompt(mode), buildUserContent(parsed as AIRequestBody))
    JSON.parse(text) // must be parseable; never forward malformed output (REQ-1.8)
    return finish(method, mode, respond(200, text))
  } catch {
    return finish(method, mode, respond(502, JSON.stringify({ error: 'AI service unavailable' })))
  }
}
