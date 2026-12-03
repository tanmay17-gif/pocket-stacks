import type { Stack } from '../schema/stack'
import { stripImageIds } from './requestShape'
import type { RepairInfo } from './repair'
import type { PatchWithInverse } from './validate'

export type AIRequest =
  | { mode: 'create'; message: string; stack?: Stack; repair?: RepairInfo }
  | { mode: 'edit'; message: string; stack: Stack; repair?: RepairInfo }

export type AIResponse = { result: Stack } | { patches: PatchWithInverse[] }

export class AIError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AIError'
  }
}

export class RateLimitError extends AIError {
  readonly retryAfterSeconds: number
  constructor(retryAfterSeconds: number) {
    super(`You are sending messages too fast. Wait ${retryAfterSeconds} seconds and try again.`)
    this.retryAfterSeconds = retryAfterSeconds
    this.name = 'RateLimitError'
  }
}

export const AI_NOT_CONFIGURED_MESSAGE =
  'AI is not set up yet. You can still use your apps and edit them by hand.'
export const AI_DAILY_CAP_MESSAGE =
  'The daily AI limit is reached. You can still use your apps and edit them by hand.'

/** The AI backend URL is unset, or the AI route reports it is not configured. */
export class AINotConfiguredError extends AIError {
  constructor() {
    super(AI_NOT_CONFIGURED_MESSAGE)
    this.name = 'AINotConfiguredError'
  }
}

/** The AI route reports the daily cap is reached. */
export class AIDailyCapError extends AIError {
  constructor() {
    super(AI_DAILY_CAP_MESSAGE)
    this.name = 'AIDailyCapError'
  }
}

export const AI_BUSY_MESSAGE = 'The AI is busy right now. Please try again in a moment.'
export const AI_RATE_LIMIT_MESSAGE =
  'The AI has reached its free usage limit for the moment. Wait a minute, then try again.'
export const AI_OFFLINE_MESSAGE = 'You are offline. Connect to the internet to use the AI. Your apps still work.'
export const AI_INVALID_MESSAGE =
  "The AI's answer did not fit, so nothing was changed. Try again, or describe it a little differently."
export const AI_REJECTED_MESSAGE = 'The AI could not take that message. Try a shorter or simpler one.'
export const AI_UNREACHABLE_MESSAGE = 'Could not reach the AI. Check your connection and try again.'

/** The AI service failed or is overloaded (HTTP 5xx). */
export class AIBusyError extends AIError {
  constructor() {
    super(AI_BUSY_MESSAGE)
    this.name = 'AIBusyError'
  }
}

/** Gemini's free-tier rate limit was hit. Not retried automatically. */
export class AIRateLimitedError extends AIError {
  constructor() {
    super(AI_RATE_LIMIT_MESSAGE)
    this.name = 'AIRateLimitedError'
  }
}

function errorCode(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const e = (data as { error?: unknown }).error
  return typeof e === 'string' ? e : undefined
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

/**
 * Sends an AI request. Returns the parsed JSON untouched (`unknown`) so the
 * caller must validate it with Zod before use. Only mode/message/stack are sent.
 */
export async function callAI(
  request: AIRequest,
  deviceToken: string,
): Promise<unknown> {
  const body = {
    mode: request.mode,
    message: request.message,
    stack: stripImageIds(request.stack),
    repair: request.repair,
  }
  const url = (import.meta.env.VITE_AI_API_URL ?? import.meta.env.VITE_API_URL) as
    | string
    | undefined
  if (!url || url.trim() === '') throw new AINotConfiguredError() // no request (12.1)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AIError(AI_UNREACHABLE_MESSAGE)
  }
  if (response.status === 429) {
    const data = await readJson(response)
    if (errorCode(data) === 'ai_daily_cap') throw new AIDailyCapError()
    if (errorCode(data) === 'ai_rate_limited') throw new AIRateLimitedError()
    const ra = (data as { retryAfter?: unknown } | undefined)?.retryAfter
    throw new RateLimitError(typeof ra === 'number' ? ra : 60)
  }
  if (response.status === 503 || response.status === 501) {
    const data = await readJson(response.clone())
    if (errorCode(data) === 'ai_not_configured') throw new AINotConfiguredError()
  }
  // Never pass the server's body on to the user. It can be JSON or an error code.
  if (response.status >= 500) throw new AIBusyError()
  if (!response.ok) throw new AIError(AI_REJECTED_MESSAGE)
  let raw: unknown
  try {
    raw = await response.json()
  } catch {
    throw new AIError(AI_INVALID_MESSAGE)
  }
  return raw
}
