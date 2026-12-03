// Owner-side orders polling with backoff (Requirements 6.11 to 6.14, 6.16 to 6.18).
// Start it only when a `publications` row exists for the stack; an unpublished
// stack must make no network request (6.18).

import type { Order } from './api/contract'
import { UnauthorizedError, pollOrders } from './api/storefrontClient'

export const POLL_INTERVAL_VISIBLE_MS = 5_000 // Requirement 6.11
export const POLL_INTERVAL_HIDDEN_MAX_MS = 300_000 // Requirement 6.12

export interface PollerDeps {
  pollOrders: typeof pollOrders
  onOrders: (orders: Order[]) => void
  onAuthRejected: () => void // Requirement 6.17
  isOnline: () => boolean
  isVisible: () => boolean
  /** Visible-state interval. Defaults to 5 s (Requirement 6.11). The multi-shop poller sets 5, 10 or 30 s. */
  baseIntervalMs?: number
  /** Random jitter added to every wait, as a share of the wait (0 to 0.1). Defaults to 0. */
  jitterRatio?: number
  /** Wait before the first request, to spread shops apart. Defaults to 0. */
  initialDelayMs?: number
  /** Injectable for fake timers and tests. */
  random?: () => number
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void
}

export interface PollDelayState {
  visible: boolean
  online: boolean
  consecutiveFailures: number
  currentDelayMs: number
}

/**
 * Delay before the next poll. Offline pauses (`Infinity`, 6.13). Visible with no failures is 5 s
 * (6.11). Hidden or failing doubles the current delay, capped at 5 minutes (6.12, 6.16).
 */
export function nextPollDelayMs(state: PollDelayState): number {
  if (!state.online) return Infinity
  if (state.visible && state.consecutiveFailures === 0) return POLL_INTERVAL_VISIBLE_MS
  const base = Math.max(POLL_INTERVAL_VISIBLE_MS, Number.isFinite(state.currentDelayMs) ? state.currentDelayMs : 0)
  return Math.min(base * 2, POLL_INTERVAL_HIDDEN_MAX_MS)
}

/** Starts polling and returns a stop function. */
export function startOrdersPoller(slug: string, ownerToken: string, deps: PollerDeps): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight = false
  let failures = 0
  const base = deps.baseIntervalMs ?? POLL_INTERVAL_VISIBLE_MS
  const jitterRatio = Math.min(Math.max(deps.jitterRatio ?? 0, 0), 0.1)
  const random = deps.random ?? Math.random
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimerFn = deps.clearTimer ?? ((id) => clearTimeout(id))
  let delay = base
  let since: string | undefined

  const clearTimer = () => {
    if (timer !== undefined) clearTimerFn(timer)
    timer = undefined
  }

  const schedule = () => {
    clearTimer()
    if (stopped) return
    const visible = deps.isVisible()
    const online = deps.isOnline()
    const next = nextPollDelayMs({ visible, online, consecutiveFailures: failures, currentDelayMs: delay })
    if (!Number.isFinite(next)) {
      delay = base // paused; the `online` event resumes
      return
    }
    // Healthy and visible: this shop's own interval. Otherwise the shared doubling, from at least `base`.
    delay = visible && failures === 0 ? base : Math.min(Math.max(base, delay) * 2, POLL_INTERVAL_HIDDEN_MAX_MS)
    timer = setTimer(() => void tick(), delay + Math.floor(random() * jitterRatio * delay))
  }

  const tick = async () => {
    clearTimer()
    if (stopped || inFlight) return
    if (!deps.isOnline()) return
    inFlight = true
    try {
      const res = await deps.pollOrders(slug, ownerToken, since)
      if (stopped) return
      since = res.serverTime
      failures = 0
      if (deps.isVisible()) delay = base
      deps.onOrders(res.orders)
    } catch (err) {
      if (stopped) return
      if (err instanceof UnauthorizedError) {
        stopped = true
        removeListeners()
        deps.onAuthRejected()
        return
      }
      failures += 1 // keep shown orders: onOrders is not called (6.16)
    } finally {
      inFlight = false
    }
    schedule()
  }

  const resetAndPollNow = () => {
    if (stopped) return
    failures = 0
    delay = base
    void tick()
  }

  const onVisibility = () => {
    if (deps.isVisible()) resetAndPollNow() // 6.14
  }
  const onOnline = () => resetAndPollNow() // 6.13
  const onOffline = () => clearTimer()

  const hasDoc = typeof document !== 'undefined'
  const hasWin = typeof window !== 'undefined'
  if (hasDoc) document.addEventListener('visibilitychange', onVisibility)
  if (hasWin) {
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
  }
  function removeListeners() {
    if (hasDoc) document.removeEventListener('visibilitychange', onVisibility)
    if (hasWin) {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }

  const initialDelay = deps.initialDelayMs ?? 0
  if (initialDelay > 0) timer = setTimer(() => void tick(), initialDelay)
  else void tick()

  return () => {
    stopped = true
    clearTimer()
    removeListeners()
  }
}
