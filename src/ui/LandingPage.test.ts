// Landing_Page render tests and routing (REQ-1.x, 2.1, 2.3, 2.7, 3.2, 3.8, 3.11).
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeScreen } from '../App'
import { PocketStacksDB } from '../data/db'
import { GALLERY } from '../landing/gallery'
import { chooseScreen } from '../landing/routing'
import { getSpeechRecognition, type SpeechRecognitionCtor } from '../landing/speech'
import {
  EXAMPLE_CHIPS,
  LANDING_HEADLINE,
  LANDING_OFFLINE_MESSAGE,
  LANDING_PRIVACY_NOTE,
  LANDING_STEPS,
  LandingPage,
} from './LandingPage'

const db = new PocketStacksDB('landing-render-test')
const FakeSpeech = class {} as unknown as SpeechRecognitionCtor

function render(opts: { online?: boolean; speech?: SpeechRecognitionCtor | null } = {}): string {
  return renderToStaticMarkup(
    createElement(LandingPage, {
      db,
      onCreated: () => {},
      onOpenStack: () => {},
      onSeeMyApps: () => {},
      online: opts.online ?? true,
      speech: opts.speech === undefined ? null : opts.speech,
    }),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('Landing_Page', () => {
  it('has exactly one h1 with the exact headline', () => {
    const html = render()
    expect(html.match(/<h1[ >]/g)).toHaveLength(1)
    expect(html).toContain(`>${LANDING_HEADLINE}</h1>`)
    expect(LANDING_HEADLINE).toBe('Say what your business does. Get your app and shop.')
  })

  it('labels the Build_Box and shows a placeholder and a disabled send button', () => {
    const html = render()
    expect(html).toMatch(/<label for="build-box"[^>]*>[^<]+<\/label>/)
    expect(html).toContain('id="build-box"')
    expect(html).toMatch(/placeholder="[^"]+"/)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/)
  })

  it('shows the mic button only when speech recognition exists', () => {
    expect(render({ speech: FakeSpeech })).toContain('Start voice input')
    expect(render({ speech: null })).not.toContain('voice input')
  })

  it('detects speech support at call time', () => {
    expect(getSpeechRecognition({})).toBeUndefined()
    expect(getSpeechRecognition({ webkitSpeechRecognition: function () {} })).toBeTypeOf('function')
  })

  it('shows at least four chips of at most 120 characters', () => {
    expect(EXAMPLE_CHIPS.length).toBeGreaterThanOrEqual(4)
    for (const chip of EXAMPLE_CHIPS) expect(chip.length).toBeLessThanOrEqual(120)
    const html = render()
    for (const chip of EXAMPLE_CHIPS) expect(html).toContain(chip)
  })

  it('shows the Gallery with a name, description and icon for each of four businesses', () => {
    const html = render()
    expect(GALLERY).toHaveLength(4)
    for (const g of GALLERY) {
      expect(html).toContain(g.name)
      expect(html).toContain(g.description)
      expect(html).toContain(g.icon)
    }
  })

  it('shows exactly three numbered steps', () => {
    const html = render()
    expect(LANDING_STEPS).toEqual(['Say what you do', 'Get your app and your shop', 'Share the link on WhatsApp'])
    const ol = /<ol[^>]*>(.*?)<\/ol>/.exec(html)?.[1] ?? ''
    expect(ol.match(/<li>/g)).toHaveLength(3)
    for (const s of LANDING_STEPS) expect(ol).toContain(s)
  })

  it('has a privacy note of at most 30 words with the three statements', () => {
    expect(LANDING_PRIVACY_NOTE.split(/\s+/).length).toBeLessThanOrEqual(30)
    expect(LANDING_PRIVACY_NOTE).toMatch(/stay on your phone/)
    expect(LANDING_PRIVACY_NOTE).toMatch(/publish/)
    expect(LANDING_PRIVACY_NOTE).toMatch(/No account/)
    expect(render()).toContain(LANDING_PRIVACY_NOTE)
  })

  it('has a See my apps link', () => {
    expect(render()).toMatch(/<a [^>]*>See my apps<\/a>/)
  })

  it('shows the offline message and keeps the Gallery enabled while offline', () => {
    const html = render({ online: false })
    expect(LANDING_OFFLINE_MESSAGE).toBe('Offline: using works, AI editing paused.')
    expect(html).toContain(LANDING_OFFLINE_MESSAGE)
    for (const g of GALLERY) {
      const btn = new RegExp(`<button[^>]*>(?:(?!</button>).)*${g.name}`).exec(html)?.[0] ?? ''
      expect(btn).not.toBe('')
      expect(btn).not.toContain('disabled')
    }
    expect(render({ online: true })).not.toContain(LANDING_OFFLINE_MESSAGE)
  })

  it('makes no network request when it renders', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('supports reduced motion and a 320 px layout', () => {
    const html = render()
    expect(html).toContain('prefers-reduced-motion: reduce')
    expect(html).not.toMatch(/width:\s*\d{4,}px/)
  })
})

describe('routing', () => {
  const base = { linkKind: null, hasCurrentStack: false, returning: false, stacksLoaded: true } as const
  it('shows the Landing_Page without the flag and the Home_Screen with it', () => {
    expect(chooseScreen(base)).toBe('landing')
    expect(chooseScreen({ ...base, returning: true })).toBe('home')
  })
  it('waits while the flag is unread', () => {
    expect(chooseScreen({ ...base, returning: null })).toBe('loading')
  })
  it('puts share and order-form links before the flag', () => {
    expect(chooseScreen({ ...base, linkKind: 'orderForm' })).toBe('orderForm')
    expect(chooseScreen({ ...base, linkKind: 'stack', returning: true })).toBe('sharePreview')
    expect(chooseScreen({ ...base, linkKind: 'orderForm', hasCurrentStack: true, returning: true })).toBe('orderForm')
  })
  it('opens an open stack ahead of the Landing_Page', () => {
    expect(chooseScreen({ ...base, hasCurrentStack: true })).toBe('stack')
  })
})

describe('Home_Screen for a returning user', () => {
  it('keeps the app list, the dashboard and the chat box', () => {
    const html = renderToStaticMarkup(
      createElement(HomeScreen, {
        stacks: [{ id: 'a', name: 'My Café', stack: {} as never, createdAt: '' }],
        onOpen: () => {},
        setNotice: () => {},
      }),
    )
    expect(html).toContain('My Café')
    expect(html).toContain('BACK UP')
    expect(html).toContain('aria-label="AI chat"')
    expect(html.indexOf('My Café')).toBeLessThan(html.indexOf('aria-label="AI chat"'))
    expect(html).not.toContain(LANDING_HEADLINE)
  })
})
