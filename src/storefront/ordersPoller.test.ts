// Unit tests for one shop's Orders_Poller (task 4.4).
// Requirements: 11.4, 11.5, 11.7, 11.8, 11.10
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UnauthorizedError } from './api/storefrontClient'
import { nextPollDelayMs, startOrdersPoller, type PollerDeps } from './ordersPoller'

const reply = () => ({ orders: [], serverTime: new Date().toISOString() })

interface Harness {
  deps: PollerDeps
  calls: number[]
  state: { online: boolean; visible: boolean; fail: boolean; unauthorized: boolean }
  authRejected: ReturnType<typeof vi.fn>
}

function harness(over: Partial<PollerDeps> = {}): Harness {
  const calls: number[] = []
  const state = { online: true, visible: true, fail: false, unauthorized: false }
  const authRejected = vi.fn()
  const deps: PollerDeps = {
    pollOrders: async () => {
      calls.push(Date.now())
      if (state.unauthorized) throw new UnauthorizedError('no', 401)
      if (state.fail) throw new Error('boom')
      return reply()
    },
    onOrders: () => undefined,
    onAuthRejected: authRejected,
    isOnline: () => state.online,
    isVisible: () => state.visible,
    random: () => 0,
    ...over,
  }
  return { deps, calls, state, authRejected }
}

const gaps = (calls: number[]) => calls.slice(1).map((t, i) => t - calls[i]!)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(0)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('nextPollDelayMs', () => {
  it('is 5 s when visible and healthy, doubles when hidden or failing, caps at 5 minutes, pauses offline', () => {
    const s = { visible: true, online: true, consecutiveFailures: 0, currentDelayMs: 5_000 }
    expect(nextPollDelayMs(s)).toBe(5_000)
    expect(nextPollDelayMs({ ...s, visible: false })).toBe(10_000)
    expect(nextPollDelayMs({ ...s, consecutiveFailures: 1, currentDelayMs: 40_000 })).toBe(80_000)
    expect(nextPollDelayMs({ ...s, visible: false, currentDelayMs: 200_000 })).toBe(300_000)
    expect(nextPollDelayMs({ ...s, online: false })).toBe(Infinity)
  })
})

describe('startOrdersPoller', () => {
  it('polls at the base interval while visible (5 s open inbox, 10 s, 30 s)', async () => {
    for (const base of [5_000, 10_000, 30_000]) {
      vi.setSystemTime(0)
      const h = harness({ baseIntervalMs: base })
      const stop = startOrdersPoller('slug', 'tok', h.deps)
      await vi.advanceTimersByTimeAsync(base * 3 + 1)
      stop()
      expect(h.calls).toHaveLength(4)
      expect(gaps(h.calls)).toEqual([base, base, base])
    }
  })

  it('doubles the wait while hidden and caps it at 5 minutes', async () => {
    const h = harness()
    h.state.visible = false
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    stop()
    expect(gaps(h.calls).slice(0, 8)).toEqual([10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000])
  })

  it('backs off after failures with the same doubling and returns to the base after a success', async () => {
    const h = harness()
    h.state.fail = true
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(10_000 + 20_000 + 40_000 + 1)
    expect(gaps(h.calls)).toEqual([10_000, 20_000, 40_000])
    h.state.fail = false
    await vi.advanceTimersByTimeAsync(80_000) // next attempt succeeds
    const n = h.calls.length
    await vi.advanceTimersByTimeAsync(5_000)
    stop()
    expect(h.calls).toHaveLength(n + 1)
    expect(gaps(h.calls).at(-1)).toBe(5_000)
  })

  it('keeps the shown orders on failure (onOrders is not called)', async () => {
    const onOrders = vi.fn()
    const h = harness({ onOrders })
    h.state.fail = true
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(30_000)
    stop()
    expect(onOrders).not.toHaveBeenCalled()
  })

  it('pauses offline and resumes at once when the online event fires', async () => {
    const et = new EventTarget()
    vi.stubGlobal('window', et)
    const h = harness()
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.calls).toHaveLength(1)
    h.state.online = false
    await vi.advanceTimersByTimeAsync(5_000) // the poll after this one finds the app offline
    const n = h.calls.length
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(h.calls).toHaveLength(n) // no request while offline
    h.state.online = true
    et.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(1_000)
    stop()
    expect(h.calls).toHaveLength(n + 1)
  })

  it('stops for good on Unauthorized and reports it once', async () => {
    const h = harness()
    h.state.unauthorized = true
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    stop()
    expect(h.calls).toHaveLength(1)
    expect(h.authRejected).toHaveBeenCalledTimes(1)
  })

  it('waits the initial delay before the first request and adds at most 10 percent jitter', async () => {
    const h = harness({ initialDelayMs: 1_000, jitterRatio: 0.5, random: () => 0.999 })
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(999)
    expect(h.calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(6_000)
    stop()
    expect(gaps(h.calls)[0]).toBe(5_000 + Math.floor(0.999 * 0.1 * 5_000)) // ratio clamped to 0.1
  })

  it('does nothing after stop', async () => {
    const h = harness()
    const stop = startOrdersPoller('slug', 'tok', h.deps)
    await vi.advanceTimersByTimeAsync(1)
    stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.calls).toHaveLength(1)
  })
})
