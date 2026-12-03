// @vitest-environment happy-dom
// Unit and render tests for the modern Landing_Page (landing-alerts-remix task 7.4).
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
  SECTION_IDS,
  SKIP_LINK_TEXT,
} from './content'
import { Hero } from './Hero'
import { LandingPage } from './LandingPage'
import { PhoneMockup } from './PhoneMockup'
import { LOOP_PAUSE_MS, MOCKUP_ARIA_LABEL, MOCKUP_WORDS, nextStepIndex, STORY_STEPS } from './phoneMockupStory'
import ThemeShowcase from './ThemeShowcase'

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

describe('structure (REQ-1.2, 1.8, 1.9)', () => {
  it('lists the sections in the required order', () => {
    const html = pageHtml()
    const marks = [
      'class="lp-skip"',
      '<header',
      'id="lp-hero-title"',
      `id="${SECTION_IDS.themes}"`,
      `id="${SECTION_IDS.examples}"`,
      `id="${SECTION_IDS.how}"`,
      `id="${SECTION_IDS.why}"`,
      `id="${SECTION_IDS.story}"`,
      `id="${SECTION_IDS.privacy}"`,
      '<footer',
    ]
    const at = marks.map((m) => html.indexOf(m))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('has exactly one h1', async () => {
    const el = await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps: noop, online: true, speech: null }))
    expect(el.querySelectorAll('h1')).toHaveLength(1)
  })

  it('gives every section a landmark with an h2 (the hero has the h1)', async () => {
    const el = await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps: noop, online: true, speech: null }))
    const sections = Array.from(el.querySelectorAll('.lp > section'))
    expect(sections).toHaveLength(7)
    for (const s of sections) {
      const labelId = s.getAttribute('aria-labelledby')
      expect(labelId).toBeTruthy()
      const heading = s.querySelector(`#${labelId}`)
      expect(heading).not.toBeNull()
      expect(['H1', 'H2']).toContain(heading!.tagName)
    }
    expect(sections.filter((s) => s.querySelector('h2'))).toHaveLength(6)
    expect(el.querySelector('header')).not.toBeNull()
    expect(el.querySelector('footer')).not.toBeNull()
    expect(el.querySelector('nav[aria-label]')).not.toBeNull()
  })
})

describe('skip link and Header (REQ-1.8, 1.5)', () => {
  it('the skip link is the first focusable element and moves focus to the Build_Box', async () => {
    const el = await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps: noop, online: true, speech: null }))
    const first = el.querySelector<HTMLElement>('a[href], button:not([disabled]), textarea, input, [tabindex]:not([tabindex="-1"])')
    expect(first?.textContent).toBe(SKIP_LINK_TEXT)
    await act(async () => first!.click())
    expect(document.activeElement?.id).toBe(BUILD_BOX_ID)
  })

  it('the Header links move focus to the section heading', async () => {
    const el = await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps: noop, online: true, speech: null }))
    const nav = el.querySelector('header nav')!
    for (const [text, id] of [['How it works', SECTION_IDS.how], ['Examples', SECTION_IDS.examples]] as const) {
      const link = Array.from(nav.querySelectorAll('a')).find((a) => a.textContent === text)!
      await act(async () => link.click())
      expect(document.activeElement?.id).toBe(id)
    }
  })

  it('"Open my apps" calls its handler', async () => {
    const onOpenMyApps = vi.fn()
    const el = await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps, online: true, speech: null }))
    await act(async () => button(el.querySelector('header')!, 'Open my apps')!.click())
    expect(onOpenMyApps).toHaveBeenCalledTimes(1)
  })
})

describe('palette contrast (REQ-8.3, 8.4, 8.5)', () => {
  const css = read('landingPage.css')
  const block = /\.lp\s*\{([^}]*)\}/.exec(css)![1]
  const palette: Record<string, string> = {}
  for (const m of block.matchAll(/--lp-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) palette[m[1]] = m[2]

  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const luminance = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    return 0.2126 * channel(((n >> 16) & 255) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255)
  }
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  // [foreground, background]
  const TEXT: [string, string][] = [
    ['ink', 'bg'], ['ink', 'surface'], ['ink', 'tint'],
    ['muted', 'bg'], ['muted', 'surface'], ['muted', 'tint'],
    ['primary', 'bg'], ['primary', 'surface'],
    ['primary-ink', 'primary'], ['accent-ink', 'accent'],
    ['bg', 'ink'], ['footer-ink', 'footer-bg'],
  ]
  const NON_TEXT: [string, string][] = [
    ['border', 'bg'], ['border', 'surface'], ['border', 'tint'],
    ['focus', 'bg'], ['focus', 'surface'], ['focus', 'tint'],
    ['footer-ink', 'footer-bg'], ['accent-ink', 'accent'], ['primary', 'bg'],
  ]

  it('reads every palette colour', () => {
    for (const name of ['bg', 'surface', 'tint', 'ink', 'muted', 'primary', 'primary-ink', 'accent', 'accent-ink', 'border', 'focus', 'footer-bg', 'footer-ink']) {
      expect(palette[name], name).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })

  it.each(TEXT)('text %s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(4.5)
  })

  it.each(NON_TEXT)('large text, border, focus or icon %s on %s is at least 3:1', (fg, bg) => {
    expect(ratio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(3)
  })

  it('the checker fails pairs below the limit', () => {
    expect(ratio('#777777', '#888888')).toBeLessThan(3)
    expect(ratio('#999999', '#ffffff')).toBeLessThan(4.5)
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5)
  })
})

describe('Reduced_Motion (REQ-8.2, 4.7)', () => {
  const css = read('landingPage.css')
  it('zeroes every duration and stops smooth scrolling under prefers-reduced-motion: reduce', () => {
    const rule = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(rule).toMatch(/animation-duration:\s*0s !important/)
    expect(rule).toMatch(/transition-duration:\s*0s !important/)
    expect(rule).toMatch(/scroll-behavior:\s*auto/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.lp-phone__word, \.lp-phone__layer \{ transition: none; \}/)
  })

  it('hover movement applies only when motion is allowed', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{[^@]*translateY/)
  })

  it('animates only transform and opacity in the Phone_Mockup', () => {
    const phone = css.slice(css.indexOf('/* Phone_Mockup'), css.indexOf('/* Theme_Showcase'))
    for (const m of phone.matchAll(/transition:\s*([^;]+);/g)) {
      expect(m[1]).not.toMatch(/\b(width|height|top|left|margin|padding|all)\b/)
    }
  })
})

describe('Phone_Mockup (REQ-4.7, 4.8, 4.4)', () => {
  function stubMotion(reduced: boolean) {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: reduced && q.includes('reduce'),
      addEventListener: noop,
      removeEventListener: noop,
    }))
  }

  it('shows one static scene with every part and runs no timer under Reduced_Motion', async () => {
    vi.useFakeTimers()
    stubMotion(true)
    const el = await mount(createElement(PhoneMockup))
    const phone = el.querySelector('.lp-phone')!
    expect(phone.getAttribute('data-scene')).toBe('static')
    expect(phone.classList.contains('is-static')).toBe(true)
    expect(el.querySelectorAll('.lp-phone__word.is-on')).toHaveLength(MOCKUP_WORDS.length)
    expect(el.querySelectorAll('.lp-phone__layer.is-on')).toHaveLength(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('has role img, one label and hides its parts from assistive technology', async () => {
    stubMotion(false)
    const el = await mount(createElement(PhoneMockup))
    const phone = el.querySelector('.lp-phone')!
    expect(phone.getAttribute('role')).toBe('img')
    expect(phone.getAttribute('aria-label')).toBe(MOCKUP_ARIA_LABEL)
    expect(phone.querySelector('.lp-phone__body')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('walks the scenes in order, then pauses at least 2 seconds before looping', async () => {
    vi.useFakeTimers()
    stubMotion(false)
    const el = await mount(createElement(PhoneMockup))
    const scene = () => el.querySelector('.lp-phone')!.getAttribute('data-scene')
    expect(scene()).toBe('typing')
    const seen: string[] = []
    for (let i = 0; i < STORY_STEPS.length - 1; i++) {
      await act(async () => vi.advanceTimersByTime(STORY_STEPS[i].durationMs))
      const s = scene()!
      if (seen[seen.length - 1] !== s) seen.push(s)
    }
    expect(seen).toEqual(['typing', 'cards', 'shop', 'order'])
    const last = STORY_STEPS[STORY_STEPS.length - 1]
    expect(last.isPause).toBe(true)
    expect(last.durationMs).toBeGreaterThanOrEqual(2000)
    expect(LOOP_PAUSE_MS).toBeGreaterThanOrEqual(2000)
    expect(nextStepIndex(STORY_STEPS.length - 1)).toBe(0)
    await act(async () => vi.advanceTimersByTime(last.durationMs))
    expect(scene()).toBe('typing')
  })

  it('stops its timer while the tab is hidden', async () => {
    vi.useFakeTimers()
    stubMotion(false)
    await mount(createElement(PhoneMockup))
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
    const el = await mount(createElement(Hero, heroProps(freshDb())))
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
    const el = await mount(createElement(Hero, heroProps(freshDb(), { onCreated })))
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
    const el = await mount(createElement(Hero, heroProps(freshDb(), { online: false })))
    await act(async () => setValue(el.querySelector('textarea')!, 'I sell tea'))
    expect(el.textContent).toContain(LANDING_OFFLINE_MESSAGE)
    expect(button(el, 'Build my shop')!.disabled).toBe(true)
  })

  it('keeps the typed words and offers a retry when the build fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')))
    const onCreated = vi.fn()
    const el = await mount(createElement(Hero, heroProps(freshDb(), { onCreated })))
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
      }),
    )
    expect(html).toContain('My Café')
    expect(html).not.toContain('Say what your business does')
  })

  it('makes no network request when it loads', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    pageHtml()
    await mount(createElement(LandingPage, { db: freshDb(), onCreated: noop, onOpenStack: noop, onOpenMyApps: noop, online: true, speech: null }))
    await flush()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('ThemeShowcase (REQ-5.1, 5.5)', () => {
  const src = read('ThemeShowcase.tsx')

  it('imports and uses the real Customer_Page_Components, not a markup copy', () => {
    expect(src).toMatch(/import \{ StorefrontView \} from '\.\.\/\.\.\/storefront\/customerPage\/StorefrontView'/)
    expect(src).toMatch(/import \{ ThemedRoot \} from '\.\.\/\.\.\/storefront\/customerPage\/ThemedRoot'/)
    expect(src).toMatch(/<StorefrontView\b/)
    expect(src).toMatch(/<ThemedRoot\b/)
    expect(src).not.toMatch(/className="ps-(product|card|header)/)
  })

  it('starts on the existing modern Theme and draws through the real components', async () => {
    const el = await mount(createElement(ThemeShowcase))
    expect(src).toMatch(/useState<CanonicalThemeId>\('modern'\)/)
    const checked = el.querySelectorAll<HTMLInputElement>('input[name="lp-theme"]:checked')
    expect(checked).toHaveLength(1)
    expect(checked[0].value).toBe('modern')
    const demo = el.querySelector('[data-testid="theme-showcase-demo"]')!
    expect(demo.querySelector('.ps-root .ps-page')).not.toBeNull()
  })
})

describe('naming', () => {
  it('never writes the name of the 1980s product in the landing sources', () => {
    const name = ['Hyper', 'Card'].join('').toLowerCase()
    for (const f of ['content.ts', 'phoneMockupStory.ts', 'Hero.tsx', 'ThemeShowcase.tsx', 'landingPage.css']) {
      expect(read(f).toLowerCase()).not.toContain(name)
    }
  })
})
