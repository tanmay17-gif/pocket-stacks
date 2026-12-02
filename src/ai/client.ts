import type { Stack } from '../schema/stack'
import type { PatchWithInverse } from './validate'

export type AIRequest =
  | { mode: 'create'; message: string; stack?: Stack }
  | { mode: 'edit'; message: string; stack: Stack }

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
  }
  let response: Response
  try {
    response = await fetch(import.meta.env.VITE_API_URL as string, {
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
    let retryAfter = 60
    try {
      const data: unknown = await response.json()
      if (
        typeof data === 'object' &&
        data !== null &&
        typeof (data as { retryAfter?: unknown }).retryAfter === 'number'
      ) {
        retryAfter = (data as { retryAfter: number }).retryAfter
      }
    } catch {
      // keep default
    }
    throw new RateLimitError(retryAfter)
  }
  if (!response.ok) {
    throw new AIError((await response.text()) || 'AI request failed')
  }
  const raw: unknown = await response.json()
  return raw
}
