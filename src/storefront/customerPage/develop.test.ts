// @vitest-environment happy-dom
// Develop_Effect tests (task 4.5).
// Requirements: 5.4, 5.8, 5.9, 5.11, 5.12, 5.13
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DevelopImage, type DevelopImageProps } from './DevelopImage'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let frames: FrameRequestCallback[] = []
let clock = 0
let getContextMode: 'ok' | 'null' | 'throws' = 'ok'
let photoCounter = 0

const freshId = () => `photo-${++photoCounter}`

/** Run queued animation frames, advancing time past the longest animation. */
function flushFrames(): void {
  for (let i = 0; i < 5; i++) {
    clock += 1000
    const queued = frames
    frames = []
    for (const cb of queued) cb(clock)
  }
}

function render(props: Partial<DevelopImageProps> & { photoId: string }): void {
  act(() => {
    root.render(createElement(DevelopImage, { src: 'https://img.test/a.jpg', alt: 'a', ...props }))
  })
}

const img = () => host.querySelector('img') as HTMLImageElement
const canvas = () => host.querySelector('canvas') as HTMLCanvasElement | null
const toggle = () => host.querySelector('.ps-develop__toggle') as HTMLButtonElement | null

function fire(el: Element, type: 'load' | 'error'): void {
  act(() => {
    el.dispatchEvent(new Event(type))
  })
}

beforeEach(() => {
  frames = []
  clock = 0
  getContextMode = 'ok'
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = []
  })
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray
      width: number
      height: number
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data
        this.width = width
        this.height = height
      }
    },
  )
  Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 4 })
  Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', { configurable: true, get: () => 4 })
  HTMLCanvasElement.prototype.getContext = (() => {
    if (getContextMode === 'null') return null
    return {
      drawImage: () => {},
      putImageData: () => {},
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        if (getContextMode === 'throws') throw new Error('tainted')
        return { data: new Uint8ClampedArray(w * h * 4).fill(128) }
      },
    }
  }) as unknown as HTMLCanvasElement['getContext']
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('DevelopImage once per photo (REQ-5.4)', () => {
  it('dithers on first load, then shows colour at once on a repeat of the same photo', () => {
    const photoId = freshId()
    render({ photoId })
    expect(img().getAttribute('crossorigin')).toBe('anonymous')
    fire(img(), 'load')
    expect(canvas()?.getAttribute('data-ready')).toBe('true')
    act(() => flushFrames())
    expect(canvas()?.style.opacity).toBe('0')

    act(() => root.unmount())
    root = createRoot(host)
    render({ photoId })
    fire(img(), 'load')
    expect(canvas()?.getAttribute('data-ready')).toBe('false')
  })
})

describe('DevelopImage fallbacks (REQ-5.8, 5.9)', () => {
  it('reloads without crossOrigin and shows a plain photo when the CORS load fails', () => {
    const onError = vi.fn()
    render({ photoId: freshId(), onError })
    fire(img(), 'error')
    expect(img().hasAttribute('crossorigin')).toBe(false)
    expect(canvas()).toBeNull()
    expect(onError).not.toHaveBeenCalled()
    fire(img(), 'load')
    expect(canvas()).toBeNull()
    fire(img(), 'error')
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('shows the plain photo when the canvas is unavailable', () => {
    getContextMode = 'null'
    render({ photoId: freshId() })
    fire(img(), 'load')
    expect(canvas()).toBeNull()
    expect(img()).not.toBeNull()
  })

  it('shows the plain photo when reading pixels throws', () => {
    getContextMode = 'throws'
    render({ photoId: freshId() })
    fire(img(), 'load')
    expect(canvas()).toBeNull()
    expect(img()).not.toBeNull()
  })
})

describe('Reduced_Motion (REQ-5.11)', () => {
  it('skips the dithered stage for a non-classic Theme', () => {
    render({ photoId: freshId(), reducedMotion: true })
    fire(img(), 'load')
    expect(canvas()?.getAttribute('data-ready')).toBe('false')
    expect(toggle()).toBeNull()
  })
})

describe('Classic toggle (REQ-5.12, 5.13)', () => {
  it('has aria-pressed that flips on click and no animation when reduced', () => {
    render({ photoId: freshId(), hold: true, reducedMotion: true })
    fire(img(), 'load')
    expect(canvas()?.getAttribute('data-ready')).toBe('true')
    expect(canvas()?.style.opacity).toBe('1')
    const btn = toggle()
    expect(btn).not.toBeNull()
    expect(btn?.getAttribute('aria-pressed')).toBe('false')
    act(() => btn?.click())
    expect(toggle()?.getAttribute('aria-pressed')).toBe('true')
    act(() => flushFrames())
    expect(canvas()?.style.opacity).toBe('0')
  })

  it('sizes the toggle to the 44 px tap target through --ps-tap-min', () => {
    const css = readFileSync(join(__dirname, 'customerPage.css'), 'utf8')
    const rule = /\.ps-develop__toggle\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toMatch(/min-width:\s*var\(--ps-tap-min\)/)
    expect(rule).toMatch(/min-height:\s*var\(--ps-tap-min\)/)
    const themes = readFileSync(join(__dirname, '../theme/themes.ts'), 'utf8')
    expect(themes).toContain('--ps-tap-min')
  })
})
describe('canvas alignment and Classic chrome (task 10.2)', () => {
  it('gives the canvas the same class as the img so box and object-fit match', () => {
    render({ photoId: freshId(), className: 'ps-card__photo', hold: true, reducedMotion: true })
    fire(img(), 'load')
    expect(canvas()?.classList.contains('ps-card__photo')).toBe(true)
    expect(canvas()?.classList.contains('ps-develop__canvas')).toBe(true)
  })
  it('puts the product colour toggle in flow, the stack row at 44 px, and spaces the tracking buttons', () => {
    const css = readFileSync(join(__dirname, 'customerPage.css'), 'utf8')
    expect(/\.ps-card__frame \.ps-develop__toggle\s*\{[^}]*position:\s*static/.test(css)).toBe(true)
    expect(/\.ps-page > \.ps-btn--secondary\s*\{[^}]*margin-top:\s*var\(--ps-space-/.test(css)).toBe(true)
    const view = readFileSync(join(__dirname, 'StorefrontView.tsx'), 'utf8')
    expect(view).toContain('aria-label="Previous card"')
    expect(view).toContain('aria-label="Next card"')
  })
})
describe('hero side gutter (task 15)', () => {
  const css = readFileSync(join(__dirname, 'customerPage.css'), 'utf8')
  const rule = (selector: string) =>
    new RegExp(`${selector.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''

  it('gives the page a 16 px gutter on phones and 24 px from 768 px, from theme variables', () => {
    expect(rule('.ps-page')).toMatch(/padding:\s*var\(--ps-space-4\)/)
    const wide = /@media \(min-width: 768px\)\s*\{\s*\.ps-page\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(wide).toMatch(/padding-inline:\s*var\(--ps-space-6\)/)
    const themes = readFileSync(join(__dirname, '../theme/themes.ts'), 'utf8')
    expect(themes).toContain("'--ps-space-4': '16px'")
    expect(themes).toContain("'--ps-space-6': '24px'")
  })

  it('keeps the hero art inside that gutter, not at the screen edges', () => {
    const art = rule('.ps-hero__art')
    expect(art).toMatch(/width:\s*100%/)
    expect(art).toMatch(/margin-inline:\s*0/)
    expect(art).not.toMatch(/100vw|--ps-hero-w/)
    expect(css).not.toMatch(/calc\(50% - var\(--ps-hero-w\)/)
  })

  it('keeps the cover look and adds no hard-coded colour to the hero rules', () => {
    expect(rule('.ps-hero__photo')).toMatch(/object-fit:\s*cover/)
    const heroCss = css.split('\n').filter((l) => /\.ps-hero/.test(l) || /^\s+(background|color|border)/.test(l)).join('\n')
    expect(heroCss).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i)
  })

  it('does not use a width that can scroll sideways at 320 px', () => {
    for (const sel of ['.ps-hero', '.ps-hero__inner', '.ps-hero__art', '.ps-hero__text']) {
      expect(rule(sel)).not.toMatch(/\b\d{3,}px\b|100vw/)
    }
  })
})
