import { RateLimitError } from './client'

/** Thrown when an AI request is attempted while the device is offline (REQ-6.1). */
export class OfflineError extends Error {
  constructor() {
    super('AI editing paused — offline.')
    this.name = 'OfflineError'
    Object.setPrototypeOf(this, OfflineError.prototype)
  }
}

/**
 * Runs `fn` only when the device is online. When offline, throws
 * `OfflineError` without calling `fn`, so no state is modified (REQ-6.1, 6.3).
 */
export async function withOnlineGuard<T>(fn: () => Promise<T>): Promise<T> {
  if (!navigator.onLine) throw new OfflineError()
  return fn()
}

/**
 * Runs `fn`. On a `RateLimitError`, reports the wait via `onWait(seconds)`,
 * sleeps for that duration, and retries `fn` once. A second `RateLimitError`
 * (or any other error) propagates without further retry (REQ-6.4, 6.5).
 */
export async function withRateLimitGuard<T>(
  fn: () => Promise<T>,
  onWait: (retryAfterSeconds: number) => void,
): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (!(err instanceof RateLimitError)) throw err
    onWait(err.retryAfterSeconds)
    await new Promise<void>((resolve) =>
      setTimeout(resolve, err.retryAfterSeconds * 1000),
    )
    return fn()
  }
}
