// @vitest-environment happy-dom
// Build_Box failure messages: daily cap, rate limit with countdown, anything else.
import 'fake-indexeddb/auto'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AIDailyCapError,
  AIError,
  AIRateLimitedError,
  AI_DAILY_CAP_MESSAGE,
  AI_RATE_LIMIT_MESSAGE,
  RateLimitError,
} from '../../../ai/client'
import { PocketStacksDB } from '../../../data/db'
import { LANDING_AI_FAILED_MESSAGE } from '../../page/content'
import BuildBoxCard from './BuildBoxCard'

const fetchAndValidate = vi.fn()
vi.mock('../../../ai/validate', () => ({
  fetchAndValidate: (...args: unknown[]) => fetchAndValidate(...args),
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const WORDS = 'I sell chai and samosas'

beforeEach(() => {
  fetchAndValidate.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mountAndSend() {
  const db = new PocketStacksDB(`bb-${Math.random()}`)
  await act(async () => {
    root.render(createElement(BuildBoxCard, { db, onCreated: () => {}, online: true, speech: null }))
  })
  const box = host.querySelector('textarea') as HTMLTextAreaElement
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    set.call(box, WORDS)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const send = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Build my shop')!
  await act(async () => {
    send.click()
  })
  await waitUntil(() => !host.textContent?.includes('Building…'))
  return box
}
async function waitUntil(cond: () => boolean, tries = 100) {
  for (let i = 0; i < tries && !cond(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
}
const note = () => host.querySelector('p[role="status"]')?.textContent ?? ''

describe('Build_Box failures', () => {
  it('shows the daily cap message and keeps the typed words', async () => {
    fetchAndValidate.mockRejectedValue(new AIDailyCapError())
    const box = await mountAndSend()
    expect(note()).toContain(AI_DAILY_CAP_MESSAGE)
    expect(box.value).toBe(WORDS)
  })

  it('shows the rate limit message when the AI route is rate limited', async () => {
    fetchAndValidate.mockRejectedValue(new AIRateLimitedError())
    const box = await mountAndSend()
    expect(note()).toContain(AI_RATE_LIMIT_MESSAGE)
    expect(box.value).toBe(WORDS)
  })

  it('counts down on a retry-after rate limit, then shows the message when it repeats', async () => {
    fetchAndValidate.mockRejectedValue(new RateLimitError(2))
    const db = new PocketStacksDB(`bb-${Math.random()}`)
    await act(async () => {
      root.render(createElement(BuildBoxCard, { db, onCreated: () => {}, online: true, speech: null }))
    })
    const box = host.querySelector('textarea') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, WORDS)
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const send = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Build my shop')!
    await act(async () => {
      send.click()
    })
    await waitUntil(() => note().includes('Retrying in 2 seconds'))
    expect(note()).toContain(AI_RATE_LIMIT_MESSAGE)
    expect(note()).toContain('Retrying in 2 seconds')
    // The guard waits 2 seconds, retries once, and the second rate limit ends the countdown.
    await waitUntil(() => !note().includes('Retrying') && !host.textContent?.includes('Building…'), 400)
    expect(note()).toContain(AI_RATE_LIMIT_MESSAGE)
    expect(note()).not.toContain('Retrying')
    expect(fetchAndValidate).toHaveBeenCalledTimes(2)
    expect(box.value).toBe(WORDS)
  })

  it('keeps the generic message for any other error', async () => {
    fetchAndValidate.mockRejectedValue(new AIError('boom'))
    const box = await mountAndSend()
    expect(note()).toContain(LANDING_AI_FAILED_MESSAGE)
    expect(box.value).toBe(WORDS)
  })
})
