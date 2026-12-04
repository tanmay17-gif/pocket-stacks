// @vitest-environment happy-dom
// Landing_Stack tests (living-stack task 2.8).
// Requirements: 1.1, 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 1.13, 2.1, 2.13
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB } from '../../data/db'
import { SKIP_LINK_TEXT } from '../page/content'
import { CARD_COPY, MAX_CARD_WORDS, cardWordCount, countWords, type CardCopyKey } from './cardCopy'
import LandingStack from './LandingStack'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EXPECTED_ORDER: CardCopyKey[] = ['buildBox', 'sayDemo', 'themeDemo', 'gallery', 'story', 'privacy', 'credits']
const noop = () => {}

let root: Root
let host: HTMLElement

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}
async function mount() {
  const db = new PocketStacksDB(`ls-${Math.random()}`)
  await act(async () => {
    root.render(
      createElement(LandingStack, {
        db,
        onCreated: noop,
        onOpenStack: noop,
        onOpenMyApps: noop,
        online: true,
        speech: null,
      }),
    )
  })
  await flush()
}
const cards = () => Array.from(host.querySelectorAll<HTMLElement>('section[data-card]'))
const clickButton = (label: 'Next' | 'Previous') => {
  const btn = host.querySelector<HTMLButtonElement>(`.ls-bar button[aria-label="${label} card"]`)
  if (!btn) throw new Error(`no ${label} button`)
  act(() => btn.click())
}
const topKey = () => host.querySelector('section[data-card][data-pos="top"]')?.getAttribute('data-card')
const press = (key: string, target: EventTarget = document.body) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
const liveRegion = () => host.querySelector('[aria-live="polite"]') as HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('Landing_Stack Cards', () => {
  it('has 5 to 7 Cards in the specified order', async () => {
    await mount()
    const keys = cards().map((c) => c.dataset.card)
    expect(keys.length).toBeGreaterThanOrEqual(5)
    expect(keys.length).toBeLessThanOrEqual(7)
    expect(keys).toEqual(EXPECTED_ORDER)
  })

  it('keeps every Card at 25 words or fewer of Card_Copy', () => {
    for (const key of Object.keys(CARD_COPY) as CardCopyKey[]) {
      expect(cardWordCount(key), key).toBeLessThanOrEqual(MAX_CARD_WORDS)
    }
    expect(countWords('  one two\nthree ')).toBe(3)
  })

  it('has one persistent "Open my apps" control, 44 px, outside every Card', async () => {
    const onOpenMyApps = vi.fn()
    const db = new PocketStacksDB(`ls-${Math.random()}`)
    await act(async () => {
      root.render(createElement(LandingStack, { db, onCreated: noop, onOpenStack: noop, onOpenMyApps, online: true, speech: null }))
    })
    const open = Array.from(host.querySelectorAll('button')).filter((b) => b.textContent === 'Open my apps')
    expect(open).toHaveLength(1)
    expect(open[0].closest('section[data-card]')).toBeNull()
    act(() => open[0].click())
    expect(onOpenMyApps).toHaveBeenCalledTimes(1)
    expect(readFileSync(resolve(__dirname, 'landingStack.css'), 'utf8')).toMatch(/\.ls-btn\s*\{[^}]*min-height:\s*var\(--ls-tap\)/)
  })

  it('marks every non-top Card inert and the top Card not inert', async () => {
    await mount()
    for (let step = 0; step < EXPECTED_ORDER.length; step++) {
      const all = cards()
      all.forEach((c, i) => {
        expect(c.hasAttribute('inert'), `step ${step} card ${i}`).toBe(i !== step)
      })
      if (step < EXPECTED_ORDER.length - 1) clickButton('Next')
    }
  })
})

describe('Landing_Stack page shell', () => {
  it('puts the skip link first in focus order and has one h1', async () => {
    await mount()
    const focusables = host.querySelectorAll<HTMLElement>('a[href], button, textarea, input, [tabindex]')
    const first = Array.from(focusables).find((e) => e.getAttribute('tabindex') !== '-1')
    expect(first?.tagName).toBe('A')
    expect(first?.textContent).toBe(SKIP_LINK_TEXT)
    expect(host.querySelectorAll('h1').length).toBe(1)
  })

  it('makes no fetch request on load', async () => {
    const spy = vi.fn(() => Promise.reject(new Error('no network expected')))
    vi.stubGlobal('fetch', spy)
    try {
      await mount()
      expect(spy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Landing_Stack flipping', () => {
  it('announces "Card 3 of 7" and moves focus to the new heading', async () => {
    await mount()
    expect(liveRegion().textContent).toBe('Card 1 of 7')
    clickButton('Next')
    clickButton('Next')
    expect(liveRegion().textContent).toBe('Card 3 of 7')
    const top = cards()[2]
    const heading = top.querySelector<HTMLElement>('[data-card-heading], h1, h2')
    expect(heading).not.toBeNull()
    expect(document.activeElement).toBe(heading)
  })

  it('keeps Build_Box state after a flip away and back', async () => {
    await mount()
    const box = host.querySelector<HTMLTextAreaElement>('textarea')!
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    act(() => {
      setter.call(box, 'I sell fresh bread')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(box.value).toBe('I sell fresh bread')
    clickButton('Next')
    clickButton('Next')
    clickButton('Previous')
    clickButton('Previous')
    expect(liveRegion().textContent).toBe('Card 1 of 7')
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('I sell fresh bread')
  })
})

describe('Landing_Stack pile, tabs and controls', () => {
  const tabButtons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.ls-tab'))

  it('shows 3 to 4 pile edges and one named tab per edge', async () => {
    await mount()
    expect(host.querySelectorAll('.ls-pile__layer').length).toBeGreaterThanOrEqual(3)
    expect(host.querySelectorAll('.ls-pile__layer').length).toBeLessThanOrEqual(4)
    expect(tabButtons()).toHaveLength(host.querySelectorAll('.ls-pile__layer').length)
    for (const t of tabButtons()) {
      expect(t.getAttribute('aria-label')).toBeTruthy()
      expect(t.getAttribute('aria-label')).toContain(t.textContent)
    }
  })

  it('jumps to a Card when its tab is tapped, then announces and focuses it', async () => {
    await mount()
    const tab = tabButtons().find((t) => t.dataset.target === 'gallery')!
    act(() => tab.click())
    expect(topKey()).toBe('gallery')
    expect(liveRegion().textContent).toBe('Card 4 of 7')
    const heading = cards()[3].querySelector<HTMLElement>('[data-card-heading], h1, h2')
    expect(document.activeElement).toBe(heading)
  })

  it('has labelled Previous and Next corner buttons inside the card frame, 44 px in CSS', async () => {
    await mount()
    for (const label of ['Previous card', 'Next card']) {
      const b = host.querySelector<HTMLElement>(`.ls-frame button[aria-label="${label}"]`)
      expect(b, label).not.toBeNull()
    }
    expect(host.querySelector('.ls-edge')).toBeNull()
    const css = readFileSync(resolve(__dirname, 'landingStack.css'), 'utf8')
    expect(css).toMatch(/\.ls-curl\s*\{[^}]*width:\s*var\(--ls-tap\)[^}]*height:\s*var\(--ls-tap\)/)
    expect(css).toMatch(/\.ls-tab\s*\{[^}]*min-height:\s*var\(--ls-tap\)/)
  })
})

describe('Landing_Stack arrow keys', () => {
  it('flips with ArrowRight on load with nothing focused, and again after pressing Next', async () => {
    await mount()
    expect(document.activeElement === document.body || document.activeElement === null).toBe(true)
    press('ArrowRight')
    expect(topKey()).toBe('sayDemo')
    clickButton('Next')
    expect(topKey()).toBe('themeDemo')
    press('ArrowRight')
    expect(topKey()).toBe('gallery')
    press('ArrowLeft')
    expect(topKey()).toBe('themeDemo')
  })

  it('never flips from a text input', async () => {
    await mount()
    press('ArrowRight', host.querySelector('textarea')!)
    expect(topKey()).toBe('buildBox')
  })

  it('never flips from a radio group', async () => {
    await mount()
    clickButton('Next')
    clickButton('Next')
    expect(topKey()).toBe('themeDemo')
    const radio = host.querySelector<HTMLInputElement>('input[type="radio"]')!
    press('ArrowRight', radio)
    expect(topKey()).toBe('themeDemo')
    const group = document.createElement('div')
    group.setAttribute('role', 'radiogroup')
    const inner = document.createElement('span')
    group.appendChild(inner)
    host.appendChild(group)
    press('ArrowRight', inner)
    expect(topKey()).toBe('themeDemo')
  })

  it('does not flip from a contenteditable element', async () => {
    await mount()
    const ed = document.createElement('div')
    ed.setAttribute('contenteditable', 'true')
    host.appendChild(ed)
    press('ArrowRight', ed)
    expect(topKey()).toBe('buildBox')
  })
})

describe('Landing_Stack flip motion (read from landingStack.css)', () => {
  const css = readFileSync(resolve(__dirname, 'landingStack.css'), 'utf8')

  it('uses a 3D turn on the long edge, transform and opacity only, 300 ms or less', () => {
    expect(css).toMatch(/perspective:\s*\d+px/)
    expect(css).toMatch(/rotateY\(/)
    expect(css).toMatch(/backface-visibility:\s*hidden/)
    const move = /--ls-move:\s*(\d+)ms/.exec(css)
    expect(Number(move![1])).toBeLessThanOrEqual(300)
    expect(Number(move![1])).toBeGreaterThanOrEqual(150)
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) {
      expect(m[1]).not.toMatch(/\b(width|height|top|left|margin|padding|all)\b/)
    }
  })

  it('has no transition at all under Reduced_Motion', () => {
    const rule = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(rule).toMatch(/\.ls-card[^{]*\{[^}]*transition:\s*none/)
    expect(rule).toMatch(/\.ls-card\[data-pos='before'\], \.ls-card\[data-pos='after'\] \{ transform: none; \}/)
  })

  it('fits the viewport: dvh with vh fallback, safe-area insets, body scrolls inside the card', () => {
    expect(css).toMatch(/height:\s*100vh;\s*height:\s*100dvh/)
    expect(css).toContain('env(safe-area-inset-top)')
    expect(css).toContain('env(safe-area-inset-bottom)')
    expect(css).toMatch(/\.ls-card__main\s*\{[^}]*overflow-y:\s*auto[^}]*overscroll-behavior:\s*contain/)
  })

  it('lays the desktop card body in two columns, text left and art right', () => {
    const desktop = css.slice(css.indexOf('@media (min-width: 900px)'))
    expect(desktop).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\)/)
    expect(desktop).toContain('.ls-card__text')
    expect(desktop).toContain('.ls-card__art')
    expect(css).toMatch(/max-width:\s*900px/)
  })
})

describe('Landing_Stack colour pairs (read from landingStack.css)', () => {
  const css = readFileSync(resolve(__dirname, 'landingStack.css'), 'utf8')
  const block = /\.ls\s*\{([^}]*)\}/.exec(css)![1]
  const vars = new Map<string, string>()
  for (const m of block.matchAll(/--ls-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) vars.set(m[1], m[2])

  const lum = (hex: string) => {
    const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const [r, g, b] = ch.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }
  const c = (name: string) => {
    const v = vars.get(name)
    if (!v) throw new Error(`--ls-${name} missing`)
    return v
  }

  it('reads the palette from custom properties', () => {
    for (const n of ['paper', 'ink', 'muted', 'dither']) expect(vars.has(n), n).toBe(true)
  })

  it.each([
    ['ink', 'paper'],
    ['paper', 'ink'],
    ['muted', 'paper'],
    ['muted', 'dither'],
    ['ink', 'dither'],
  ])('text pair %s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    ['ink', 'paper'],
    ['ink', 'dither'],
  ])('border and focus pair %s against %s is at least 3:1', (fg, bg) => {
    expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(3)
  })
})
