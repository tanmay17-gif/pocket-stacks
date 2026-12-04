// @vitest-environment happy-dom
// Home_Deck tests (living-stack task 6.3).
// Requirements: 7.1, 7.2, 7.3, 7.5
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HomeDeck } from './HomeDeck'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

const apps = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `id-${i}`, name: `App ${i}` }))

function stubMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduce && q.includes('prefers-reduced-motion'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
}

async function mount(stacks: { id: string; name: string }[], onOpen: (id: string) => void = () => {}) {
  await act(async () => {
    root.render(createElement(HomeDeck, { stacks, onOpen }))
  })
}

const buttons = () => Array.from(host.querySelectorAll('button'))

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  stubMotion(false)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('HomeDeck list semantics', () => {
  it('renders ul > li with aria-label and keeps the given order', async () => {
    const list = apps(3).reverse()
    await mount(list)
    const ul = host.querySelector('ul')
    expect(ul?.getAttribute('aria-label')).toBe('Your apps')
    const items = Array.from(ul!.children)
    expect(items.map((li) => li.tagName)).toEqual(['LI', 'LI', 'LI'])
    expect(items.map((li) => li.textContent)).toEqual(['App 2', 'App 1', 'App 0'])
  })

  it('shows the empty line and no list for 0 apps', async () => {
    await mount([])
    expect(host.querySelector('ul')).toBeNull()
    expect(host.textContent).toContain('No apps yet')
  })

  it('renders 2 and 10 apps in order, one named button each', async () => {
    for (const n of [2, 10]) {
      await mount(apps(n))
      expect(host.querySelectorAll('ul > li')).toHaveLength(n)
      expect(buttons().map((b) => b.textContent)).toEqual(apps(n).map((a) => a.name))
    }
  })

  it('keeps every fan strip at least 44 px tall in css', () => {
    const css = readFileSync(resolve(__dirname, 'homeDeck.css'), 'utf8')
    const strip = Number(css.match(/--ps-deck-strip:\s*(\d+)px/)?.[1])
    expect(strip).toBeGreaterThanOrEqual(44)
    expect(css).not.toMatch(/url\(/)
  })

  it('renders 1 app and 50 apps', async () => {
    await mount(apps(1))
    expect(host.querySelectorAll('li')).toHaveLength(1)
    await mount(apps(50))
    expect(host.querySelectorAll('li')).toHaveLength(50)
    expect(buttons()).toHaveLength(50)
  })
})

describe('HomeDeck touch targets', () => {
  it('css gives every card at least 44 px width and height', () => {
    const css = readFileSync(resolve(__dirname, 'homeDeck.css'), 'utf8')
    const rule = css.match(/\.ps-deck__card\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toMatch(/min-width:\s*44px/)
    expect(rule).toMatch(/min-height:\s*44px/)
  })

  it('css pins the tab to the top of each card', () => {
    const css = readFileSync(resolve(__dirname, 'homeDeck.css'), 'utf8')
    const rule = css.match(/\.ps-deck__card\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toMatch(/display:\s*flex/)
    expect(rule).toMatch(/flex-direction:\s*column/)
    expect(rule).toMatch(/justify-content:\s*flex-start/)
    expect(rule).toMatch(/align-items:\s*flex-start/)
    expect(rule).toMatch(/text-align:\s*left/)
  })

  it('each app is exactly one card button', async () => {
    await mount(apps(4))
    expect(buttons()).toHaveLength(4)
    for (const b of buttons()) expect(b.className).toContain('ps-deck__card')
  })
})

describe('HomeDeck open handler', () => {
  it('calls onOpen once after the flip, ignoring a second tap meanwhile', async () => {
    vi.useFakeTimers()
    const onOpen = vi.fn()
    await mount(apps(2), onOpen)
    await act(async () => {
      buttons()[1]!.click()
    })
    expect(onOpen).not.toHaveBeenCalled()
    expect(buttons()[1]!.className).toContain('ps-deck__card--opening')
    await act(async () => {
      buttons()[1]!.click()
      buttons()[0]!.click()
    })
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith('id-1')
  })

  it('calls onOpen immediately under reduced motion', async () => {
    stubMotion(true)
    vi.useFakeTimers()
    const onOpen = vi.fn()
    await mount(apps(2), onOpen)
    await act(async () => {
      buttons()[0]!.click()
    })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith('id-0')
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})
