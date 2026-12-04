// @vitest-environment happy-dom
// Unit and render tests for the Landing_Page, now the Landing_Stack of Cards (living-stack task 2.6).
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HomeScreen } from '../../App'
import { PocketStacksDB } from '../../data/db'
import { getStack } from '../../data/repositories/stacksRepo'
import { GALLERY } from '../gallery'
import { hasReturningFlag } from '../returningFlag'
import { chooseScreen } from '../routing'
import type { SpeechRecognitionCtor } from '../speech'
import {
  BUILD_BOX_ID,
  EXAMPLE_CHIPS,
  LANDING_AI_FAILED_MESSAGE,
  LANDING_OFFLINE_MESSAGE,
  SKIP_LINK_TEXT,
} from './content'
import { LandingPage } from './LandingPage'
import { CARD_COPY } from '../stack/cardCopy'
import { BuildBoxCard } from '../stack/cards/BuildBoxCard'
import { SayDemoCard } from '../stack/cards/SayDemoCard'
import ThemeDemoCard from '../stack/cards/ThemeDemoCard'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const here = (f: string) => resolve(__dirname, f)
const read = (f: string) => readFileSync(here(f), 'utf8')
const freshDb = () => new PocketStacksDB(`lp-${Math.random()}`)
const noop = () => {}
const FakeSpeech = class {} as unknown as SpeechRecognitionCtor

let root: Root | null = null
let host: HTMLElement | null = null

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(node))
  return host
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  root = null
  host = null
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

beforeEach(() => {
  Element.prototype.scrollIntoView = noop
})

function pageHtml(extra: { online?: boolean; speech?: SpeechRecognitionCtor | null } = {}): string {
  return renderToStaticMarkup(
    createElement(LandingPage, {
      db: freshDb(),
      onCreated: noop,
      onOpenStack: noop,
      onOpenMyApps: noop,
      online: extra.online ?? true,
      speech: extra.speech === undefined ? null : extra.speech,
    }),
  )
}

function setValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  setter.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const button = (c: ParentNode, text: string) =>
  Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined

const CARD_KEYS = ['buildBox', 'sayDemo', 'themeDemo', 'gallery', 'story', 'privacy', 'credits'] as const
const mountPage = () =>
  mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps: noop, online: true, speech: null }))

describe('structure (REQ-1.2, 1.8, 1.9, 2.13)', () => {
  it('lists the skip link, then the Cards in the required order, then the bar', () => {
    const html = pageHtml()
    const marks = [
      'class="ls-skip"',
      ...CARD_KEYS.map((k) => `data-card="${k}"`),
      'class="ls-bar"',
    ]
    const at = marks.map((m) => html.indexOf(m))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('has exactly one h1', async () => {
    const el = await mountPage()
    expect(el.querySelectorAll('h1')).toHaveLength(1)
  })

  it('gives every Card a labelled group landmark with a heading, and only the Top_Card is reachable', async () => {
    const el = await mountPage()
    const cards = Array.from(el.querySelectorAll('.ls-card'))
    expect(cards).toHaveLength(CARD_KEYS.length)
    cards.forEach((c, i) => {
      expect(c.getAttribute('role')).toBe('group')
      expect(c.getAttribute('aria-roledescription')).toBe('card')
      expect(c.getAttribute('aria-label')).toBeTruthy()
      expect(c.getAttribute('data-card')).toBe(CARD_KEYS[i])
      expect(c.querySelector('h1, h2')).not.toBeNull()
      expect(c.hasAttribute('inert')).toBe(i !== 0)
      expect(c.getAttribute('data-pos')).toBe(i === 0 ? 'top' : 'after')
    })
    expect(cards[0].querySelector('h1')).not.toBeNull()
    expect(cards.slice(1).filter((c) => c.querySelector('h2'))).toHaveLength(CARD_KEYS.length - 1)
    expect(el.querySelector('.ls-bar')).not.toBeNull()
    expect(el.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull()
  })

  it('draws the headings from Card_Copy', async () => {
    const el = await mountPage()
    const labels = Array.from(el.querySelectorAll('.ls-card')).map((c) => c.getAttribute('aria-label'))
    expect(labels).toEqual(CARD_KEYS.map((k) => CARD_COPY[k].heading))
  })
})

describe('skip link, Flip bar and Open my apps (REQ-1.8, 1.5)', () => {
  it('the skip link is the first focusable element and moves focus to the Build_Box', async () => {
    const el = await mountPage()
    const first = el.querySelector<HTMLElement>('a[href], button:not([disabled]), textarea, input, [tabindex]:not([tabindex="-1"])')
    expect(first?.textContent).toBe(SKIP_LINK_TEXT)
    await act(async () => first!.click())
    expect(document.activeElement?.id).toBe(BUILD_BOX_ID)
  })

  it('Next and Previous move the Top_Card, move focus to its heading and announce the position', async () => {
    const el = await mountPage()
    const bar = el.querySelector('.ls-bar')!
    const curl = (label: string) => bar.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
    await act(async () => curl('Next card').click())
    const top = el.querySelector('.ls-card[data-pos="top"]')!
    expect(top.getAttribute('data-card')).toBe('sayDemo')
    expect(top.hasAttribute('inert')).toBe(false)
    expect(el.querySelector('.ls-card[data-card="buildBox"]')!.hasAttribute('inert')).toBe(true)
    expect(document.activeElement).toBe(top.querySelector('[data-card-heading], h1, h2'))
    expect(el.querySelector('[role="status"][aria-live="polite"]')!.textContent).toMatch(/2/)
    await act(async () => curl('Previous card').click())
    expect(el.querySelector('.ls-card[data-pos="top"]')!.getAttribute('data-card')).toBe('buildBox')
  })

  it('ArrowRight and ArrowLeft flip, but not while typing in the Build_Box', async () => {
    const el = await mountPage()
    const box = el.querySelector<HTMLTextAreaElement>(`#${BUILD_BOX_ID}`)!
    const topCard = () => el.querySelector('.ls-card[data-pos="top"]')!.getAttribute('data-card')
    await act(async () => {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    })
    expect(topCard()).toBe('buildBox')
    // Nothing focused: the key goes to the body and still flips (document-level listener).
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    })
    expect(topCard()).toBe('sayDemo')
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    })
    expect(topCard()).toBe('buildBox')
  })
  it('has one small persistent "Open my apps" control outside the Cards and calls its handler', async () => {
    const onOpenMyApps = vi.fn()
    const el = await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps, online: true, speech: null }))
    const buttons = Array.from(el.querySelectorAll('button')).filter((b) => b.textContent === 'Open my apps')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].closest('.ls-card')).toBeNull()
    expect(buttons[0].hasAttribute('inert') || buttons[0].closest('[inert]')).toBeFalsy()
    await act(async () => buttons[0].click())
    expect(onOpenMyApps).toHaveBeenCalledTimes(1)
    // The persistent control stays after a Flip.
    await act(async () => el.querySelector<HTMLButtonElement>('button[aria-label="Next card"]')!.click())
    expect(Array.from(el.querySelectorAll('button')).filter((b) => b.textContent === 'Open my apps')).toHaveLength(1)
  })
})
describe('palette contrast (REQ-8.3, 8.4, 8.5)', () => {
  const css = read('../stack/landingStack.css')
  const block = /\.ls\s*\{([^}]*)\}/.exec(css)![1]
  const palette: Record<string, string> = {}
  for (const m of block.matchAll(/--ls-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) palette[m[1]] = m[2]

  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const luminance = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    return 0.2126 * channel(((n >> 16) & 255) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255)
  }
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  // [foreground, background]. The dither colour is the dot pattern under body text.
  const TEXT: [string, string][] = [
    ['ink', 'paper'], ['ink', 'dither'],
    ['muted', 'paper'], ['muted', 'dither'],
    ['paper', 'ink'],
  ]
  const NON_TEXT: [string, string][] = [
    ['ink', 'paper'], ['ink', 'dither'], ['paper', 'ink'],
  ]

  it('reads every palette colour', () => {
    for (const name of ['paper', 'ink', 'muted', 'dither']) {
      expect(palette[name], name).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })

  it.each(TEXT)('text %s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(4.5)
  })

  it.each(NON_TEXT)('border, focus ring or icon %s on %s is at least 3:1', (fg, bg) => {
    expect(ratio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(3)
  })

  it('the checker fails pairs below the limit', () => {
    expect(ratio('#777777', '#888888')).toBeLessThan(3)
    expect(ratio('#999999', '#ffffff')).toBeLessThan(4.5)
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5)
  })
})

describe('Reduced_Motion (REQ-8.2, 4.7)', () => {
  const css = read('../stack/landingStack.css')
  it('removes every Card, button and gallery transition and animation under prefers-reduced-motion: reduce', () => {
    const rule = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(rule).toContain('@media (prefers-reduced-motion: reduce)')
    expect(rule).toMatch(/\.ls-card[^{]*\{[^}]*transition:\s*none/)
    expect(rule).toMatch(/\.ls-card[^{]*\{[^}]*animation:\s*none/)
    expect(rule).toMatch(/\.ls-card\[data-pos='before'\], \.ls-card\[data-pos='after'\] \{ transform: none; \}/)
  })

  it('animates only transform and opacity (visibility only delays the hide)', () => {
    const sources = [css, read('../stack/cards/SayDemoCard.tsx')]
    for (const src of sources) {
      for (const m of src.matchAll(/transition:\s*([^;`'}]+)/g)) {
        expect(m[1]).not.toMatch(/\b(width|height|top|left|margin|padding|all)\b/)
      }
    }
  })
})

describe('Say demo Card (REQ-4.7, 4.8, 4.4)', () => {
  function stubMotion(reduced: boolean) {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: reduced && q.includes('reduce'),
      addEventListener: noop,
      removeEventListener: noop,
    }))
  }
  const TICK_MS = 450
  const scene = (el: HTMLElement) => el.querySelector('.ls-say__scene')!.getAttribute('data-scene')

  it('shows one static scene with every part and runs no timer under Reduced_Motion', async () => {
    vi.useFakeTimers()
    stubMotion(true)
    const el = await mount(createElement(SayDemoCard))
    const phone = el.querySelector('.ls-say__scene')!
    expect(scene(el)).toBe('static')
    expect(phone.classList.contains('is-static')).toBe(true)
    const words = Array.from(el.querySelectorAll<HTMLElement>('.ls-say__word'))
    expect(words.length).toBeGreaterThan(0)
    for (const w of words) expect(w.style.opacity).toBe('1')
    const cards = Array.from(el.querySelectorAll<HTMLElement>('.ls-say__card'))
    expect(cards).toHaveLength(3)
    for (const c of cards) expect(c.style.opacity).toBe('1')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('has role img, one label and hides its parts from assistive technology', async () => {
    stubMotion(false)
    const el = await mount(createElement(SayDemoCard))
    const phone = el.querySelector('.ls-say__scene')!
    expect(phone.getAttribute('role')).toBe('img')
    expect(phone.getAttribute('aria-label')).toBeTruthy()
    expect(phone.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
  })

  it('reveals the words, then the cards, holds the full scene for at least 2 seconds, then loops', async () => {
    vi.useFakeTimers()
    stubMotion(false)
    const el = await mount(createElement(SayDemoCard))
    const wordCount = el.querySelectorAll('.ls-say__word').length
    const cardCount = el.querySelectorAll('.ls-say__card').length
    const shown = (sel: string) => Array.from(el.querySelectorAll<HTMLElement>(sel)).filter((n) => n.style.opacity === '1').length
    expect(scene(el)).toBe('0')
    expect(shown('.ls-say__word')).toBe(0)
    const full = wordCount + cardCount
    for (let t = 1; t <= full; t++) {
      await act(async () => vi.advanceTimersByTime(TICK_MS))
      expect(scene(el)).toBe(String(t))
    }
    expect(shown('.ls-say__word')).toBe(wordCount)
    expect(shown('.ls-say__card')).toBe(cardCount)
    // The full scene holds for 5 ticks (2250 ms, at least 2 seconds) before the loop restarts.
    const holdTicks = 4
    expect(holdTicks * TICK_MS + TICK_MS).toBeGreaterThanOrEqual(2000)
    for (let h = 0; h < holdTicks; h++) {
      await act(async () => vi.advanceTimersByTime(TICK_MS))
      expect(shown('.ls-say__card')).toBe(cardCount)
    }
    expect(scene(el)).toBe(String(full + holdTicks))
    await act(async () => vi.advanceTimersByTime(TICK_MS))
    expect(scene(el)).toBe('0')
  })

  it('stops its timer while the tab is hidden', async () => {
    vi.useFakeTimers()
    stubMotion(false)
    await mount(createElement(SayDemoCard))
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('Build_Box (REQ-3.5, 3.7, 3.8, 3.9, 7.1, 7.2)', () => {
  const heroProps = (db: PocketStacksDB, extra: object = {}) => ({ db, onCreated: noop, online: true, speech: null, ...extra })

  it('has a disabled Send button while the box is empty or blank', async () => {
    const el = await mount(createElement(BuildBoxCard, heroProps(freshDb())))
    const send = button(el, 'Build my shop')!
    expect(send.disabled).toBe(true)
    const box = el.querySelector('textarea')!
    await act(async () => setValue(box, '   \n '))
    expect(button(el, 'Build my shop')!.disabled).toBe(true)
    await act(async () => setValue(box, 'I sell tea'))
    expect(button(el, 'Build my shop')!.disabled).toBe(false)
  })

  it('a chip fills the box and focuses it without sending', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const onCreated = vi.fn()
    const el = await mount(createElement(BuildBoxCard, heroProps(freshDb(), { onCreated })))
    for (const chip of EXAMPLE_CHIPS) {
      await act(async () => button(el, chip)!.click())
      const box = el.querySelector('textarea')!
      expect(box.value).toBe(chip)
      expect(document.activeElement).toBe(box)
    }
    await flush()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(onCreated).not.toHaveBeenCalled()
  })

  it('shows no microphone without the speech API, and one with it', () => {
    expect(pageHtml({ speech: null })).not.toContain('voice input')
    expect(pageHtml({ speech: FakeSpeech })).toContain('Start voice input')
  })

  it('shows the offline message and keeps Send disabled while offline', async () => {
    const el = await mount(createElement(BuildBoxCard, heroProps(freshDb(), { online: false })))
    await act(async () => setValue(el.querySelector('textarea')!, 'I sell tea'))
    expect(el.textContent).toContain(LANDING_OFFLINE_MESSAGE)
    expect(button(el, 'Build my shop')!.disabled).toBe(true)
  })

  it('keeps the typed words and offers a retry when the build fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    const onCreated = vi.fn()
    const el = await mount(createElement(BuildBoxCard, heroProps(freshDb(), { onCreated })))
    await act(async () => setValue(el.querySelector('textarea')!, 'I sell tea'))
    await act(async () => button(el, 'Build my shop')!.click())
    await flush()
    expect(el.textContent).toContain(LANDING_AI_FAILED_MESSAGE)
    expect(el.querySelector('textarea')!.value).toBe('I sell tea')
    expect(button(el, 'Try again')).toBeDefined()
    expect(onCreated).not.toHaveBeenCalled()
  })
})

describe('Gallery (REQ-3.8, 3.9, 6.2)', () => {
  it('opens a business in one tap and a second tap makes no duplicate', async () => {
    const db = freshDb()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const onOpenStack = vi.fn()
    const el = await mount(createElement(LandingPage, { db, onCreated: noop, onOpenStack, onOpenMyApps: noop, online: true, speech: null }))
    const entry = GALLERY[0]
    const card = button(el, entry.name)!
    await act(async () => card.click())
    await flush()
    expect(onOpenStack).toHaveBeenCalledWith(entry.id)
    await act(async () => card.click())
    await flush()
    expect(onOpenStack).toHaveBeenCalledTimes(2)
    expect(await getStack(db, entry.id)).toBeDefined()
    expect(await db.stacks.where('id').equals(entry.id).count()).toBe(1)
    expect(await db.stacks.count()).toBe(1)
    expect(await hasReturningFlag(db)).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('routing and load (REQ-1.1, 2.1, 16.7)', () => {
  const base = { linkKind: null, hasCurrentStack: false, returning: false, stacksLoaded: true } as const
  it('shows the Landing_Page without the Returning_Flag and the Home_Screen with it', () => {
    expect(chooseScreen(base)).toBe('landing')
    expect(chooseScreen({ ...base, returning: true })).toBe('home')
    expect(chooseScreen({ ...base, returning: null })).toBe('loading')
  })
  it('puts share and order-form links, then an open stack, before the flag', () => {
    expect(chooseScreen({ ...base, linkKind: 'orderForm', returning: true })).toBe('orderForm')
    expect(chooseScreen({ ...base, linkKind: 'stack' })).toBe('sharePreview')
    expect(chooseScreen({ ...base, hasCurrentStack: true })).toBe('stack')
  })
  it('keeps the Home_Screen free of the landing headline', () => {
    const html = renderToStaticMarkup(
      createElement(HomeScreen, {
        stacks: [{ id: 'a', name: 'My Café', stack: {} as never, createdAt: '' }],
        onOpen: noop,
        setNotice: noop,
        onBackToIntro: noop,
      }),
    )
    expect(html).toContain('My Café')
    expect(html).not.toContain('Say what your business does')
  })

  it('makes no network request when it loads', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    pageHtml()
    await mountPage()
    await flush()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('Theme demo Card (REQ-5.1, 5.5)', () => {
  const src = read('../stack/cards/ThemeDemoCard.tsx')

  it('imports and uses the real Customer_Page_Components, not a markup copy', () => {
    expect(src).toMatch(/import \{ StorefrontView \} from '\.\.\/\.\.\/\.\.\/storefront\/customerPage\/StorefrontView'/)
    expect(src).toMatch(/import \{ ThemedRoot \} from '\.\.\/\.\.\/\.\.\/storefront\/customerPage\/ThemedRoot'/)
    expect(src).toMatch(/<StorefrontView\b/)
    expect(src).toMatch(/<ThemedRoot\b/)
    expect(src).not.toMatch(/className="ps-(product|card|header)/)
  })

  it('starts on the existing modern Theme, draws through the real components and is view-only', async () => {
    const el = await mount(createElement(ThemeDemoCard))
    expect(src).toMatch(/useState<CanonicalThemeId>\('modern'\)/)
    const checked = el.querySelectorAll<HTMLInputElement>('input[name="ls-theme"]:checked')
    expect(checked).toHaveLength(1)
    expect(checked[0].value).toBe('modern')
    const demo = el.querySelector('[data-testid="theme-demo-card"]')!
    expect(demo.querySelector('.ps-root .ps-page')).not.toBeNull()
    expect(demo.hasAttribute('inert')).toBe(true)
  })
})

describe('naming', () => {
  it('never writes the name of the 1980s product in the landing sources', () => {
    const name = ['Hyper', 'Card'].join('').toLowerCase()
    for (const f of [
      'content.ts',
      '../stack/cardCopy.ts',
      '../stack/LandingStack.tsx',
      '../stack/cards/BuildBoxCard.tsx',
      '../stack/cards/SayDemoCard.tsx',
      '../stack/cards/ThemeDemoCard.tsx',
      '../stack/cards/StoryCard.tsx',
      '../stack/landingStack.css',
    ]) {
      expect(read(f).toLowerCase()).not.toContain(name)
    }
  })
})
