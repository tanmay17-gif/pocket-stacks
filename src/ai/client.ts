import type { Stack } from '../schema/stack'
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
    super(`Rate limited. Retry after ${retryAfterSeconds}s.`)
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

export const AI_BUSY_MESSAGE =
  'The AI is busy right now (the free usage limit was reached). Please wait a minute and try again. You can still use and edit your apps by hand.'

/** Gemini's free-tier rate limit was hit. Not retried automatically. */
export class AIBusyError extends AIError {
  constructor() {
    super(AI_BUSY_MESSAGE)
    this.name = 'AIBusyError'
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
    stack: request.stack,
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
    throw new AIError('Could not reach the AI service. Check your connection.')
  }
  if (response.status === 429) {
    const data = await readJson(response)
    if (errorCode(data) === 'ai_daily_cap') throw new AIDailyCapError()
    if (errorCode(data) === 'ai_rate_limited') throw new AIBusyError()
    const ra = (data as { retryAfter?: unknown } | undefined)?.retryAfter
    throw new RateLimitError(typeof ra === 'number' ? ra : 60)
  }
  if (response.status === 503 || response.status === 501) {
    const data = await readJson(response.clone())
    if (errorCode(data) === 'ai_not_configured') throw new AINotConfiguredError()
  }
  if (!response.ok) {
    throw new AIError((await response.text()) || 'AI request failed')
  }
  const raw: unknown = await response.json()
  return raw
}
