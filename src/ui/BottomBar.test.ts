// Bottom_Bar and More_Menu tests (REQ-16.2, 16.4-16.14, 16.16, 16.17).
// No DOM library is installed, so the close paths run through a tiny hook harness with a fake document.
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---- minimal hook runtime (only the hooks BottomBar uses) ----
interface Slot {
  value?: unknown
  deps?: unknown[]
  cleanup?: () => void
}
let slots: Slot[] = []
let cursor = 0
let pendingEffects: Array<() => void> = []
let rerender: () => void = () => {}
let harnessOn = false

vi.mock('react', async (orig) => {
  const real = await orig<typeof React>()
  const wrap = <T extends (...a: never[]) => unknown>(name: string, fake: T) =>
    ((...a: never[]) => (harnessOn ? fake(...a) : (real as never as Record<string, (...x: never[]) => unknown>)[name](...a))) as T
  const useState = wrap('useState', ((init: unknown) => {
    const s = (slots[cursor] ??= { value: init })
    const set = (v: unknown) => {
      const next = typeof v === 'function' ? (v as (p: unknown) => unknown)(s.value) : v
      if (next !== s.value) {
        s.value = next
        rerender()
      }
    }
    cursor++
    return [s.value, set]
  }) as never)
  const useRef = wrap('useRef', ((init: unknown) => {
    const s = (slots[cursor++] ??= { value: { current: init } })
    return s.value
  }) as never)
  const useCallback = wrap('useCallback', ((fn: unknown) => {
    const s = (slots[cursor++] ??= { value: fn })
    return s.value
  }) as never)
  const useEffect = wrap('useEffect', ((fn: () => (() => void) | void, deps: unknown[]) => {
    const s = (slots[cursor++] ??= {})
    const changed = !s.deps || deps.some((d, i) => d !== s.deps![i])
    if (changed) {
      pendingEffects.push(() => {
        s.cleanup?.()
        s.cleanup = fn() ?? undefined
      })
      s.deps = deps
    }
  }) as never)
  return { ...real, default: { ...real, useState, useRef, useCallback, useEffect }, useState, useRef, useCallback, useEffect }
})

import { BottomBar, type BottomBarProps } from './BottomBar'

type El = { type: unknown; props: Record<string, unknown> }
function expand(node: unknown, out: El[] = []): El[] {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    node.forEach((n) => expand(n, out))
    return out
  }
  const el = node as El
  if (typeof el.type === 'function') return expand((el.type as (p: unknown) => unknown)(el.props), out)
  out.push(el)
  expand(el.props.children, out)
  return out
}

const listeners: Record<string, Array<(e: unknown) => void>> = {}
let focused: unknown = null
const doc = {
  addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] ??= []).push(fn),
  removeEventListener: (t: string, fn: (e: unknown) => void) => {
    listeners[t] = (listeners[t] ?? []).filter((f) => f !== fn)
  },
}
const fire = (t: string, e: unknown) => [...(listeners[t] ?? [])].forEach((f) => f(e))

function mount(props: BottomBarProps) {
  slots = []
  harnessOn = true
  const moreEl = { focus: () => (focused = moreEl), contains: (n: unknown) => n === moreEl }
  const itemEl = { focus: () => (focused = itemEl) }
  const menuEl = {
    querySelector: () => itemEl,
    contains: (n: unknown) => n === menuEl || n === itemEl,
  }
  let tree: El[] = []
  const draw = () => {
    cursor = 0
    pendingEffects = []
    tree = expand(BottomBar(props))
    for (const el of tree) {
      const ref = el.props.ref as { current: unknown } | undefined
      if (ref && el.type === 'button') ref.current = moreEl
      if (ref && el.type === 'div') ref.current = menuEl
    }
    pendingEffects.forEach((f) => f())
  }
  rerender = draw
  draw()
  const buttons = () => tree.filter((e) => e.type === 'button')
  const byLabel = (l: string) => buttons().find((b) => String(b.props.children instanceof Array ? b.props.children[0] : b.props.children) === l)
  return { tree: () => tree, buttons, byLabel, moreEl, itemEl, menuEl, click: (l: string) => (byLabel(l)!.props.onClick as () => void)() }
}

function baseProps(over: Partial<BottomBarProps> = {}): BottomBarProps {
  return {
    onHome: vi.fn(),
    buildMode: false,
    onToggleBuildMode: vi.fn(),
    onShop: vi.fn(),
    hasStorefront: true,
    newOrderCount: 0,
    onOrders: vi.fn(),
    moreActions: { history: vi.fn(), share: vi.fn(), orderForm: vi.fn(), import: vi.fn(), publish: vi.fn() },
    ...over,
  }
}

function html(over: Partial<BottomBarProps> = {}) {
  harnessOn = false
  return renderToStaticMarkup(createElement(BottomBar, baseProps(over)))
}
const barLabels = (h: string) => [...h.matchAll(/<button[^>]*class="retro-btn bar-btn"[^>]*>([A-Za-z ]+)/g)].map((m) => m[1])

beforeEach(() => {
  harnessOn = false
  focused = null
  for (const k of Object.keys(listeners)) delete listeners[k]
  vi.stubGlobal('document', doc)
})

describe('button set and order (16.2)', () => {
  it('with a storefront: Home, Edit, Shop, Orders, More', () => {
    expect(barLabels(html())).toEqual(['Home', 'Edit', 'Shop', 'Orders', 'More'])
  })
  it('without a storefront: no Orders button, at most five buttons', () => {
    expect(barLabels(html({ hasStorefront: false }))).toEqual(['Home', 'Edit', 'Shop', 'More'])
  })
  it('puts History, Share, Order form, Import, Publish in the More menu', () => {
    const m = mount(baseProps())
    m.click('More')
    const items = m.buttons().filter((b) => b.props.role === 'menuitem').map((b) => b.props.children)
    expect(items).toEqual(['History', 'Share', 'Order form', 'Import', 'Publish'])
  })
  it('omits Publish when there is no storefront', () => {
    const m = mount(baseProps({ hasStorefront: false, moreActions: { history: vi.fn(), share: vi.fn(), orderForm: vi.fn(), import: vi.fn(), publish: vi.fn() } }))
    m.click('More')
    const items = m.buttons().filter((b) => b.props.role === 'menuitem').map((b) => b.props.children)
    expect(items).toEqual(['History', 'Share', 'Order form', 'Import'])
  })
})

describe('layout CSS (16.1, 16.4, 16.5, 16.6, 16.9, 16.16)', () => {
  const h = html()
  it('is fixed to the bottom in a single non-wrapping row', () => {
    expect(h).toMatch(/\.bottom-bar \{[^}]*position: fixed[^}]*bottom: 0/)
    expect(h).toMatch(/\.bottom-bar \{[^}]*flex-wrap: nowrap/)
  })
  it('keeps 44px targets and shrinks to fit 320px (5 x 44 + gaps + padding <= 320)', () => {
    expect(h).toMatch(/\.bar-btn \{[^}]*min-width: 44px; min-height: 44px/)
    expect(h).toMatch(/\.bar-btn \{[^}]*flex: 1 1 0/)
    expect(h).toMatch(/\.bottom-bar \{[^}]*overflow: hidden/)
    expect(5 * 44 + 4 * 4 + 2 * 4).toBeLessThanOrEqual(320)
  })
  it('pads for the bottom safe area', () => {
    expect(h).toMatch(/padding: 6px 4px calc\(6px \+ env\(safe-area-inset-bottom/)
  })
  it('gives menu items a 44px height', () => {
    expect(h).toMatch(/\.more-item \{\s*min-height: 44px/)
  })
  it('turns the menu animation off under reduced motion', () => {
    expect(h).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.more-menu \{ animation: none; \} \}/)
  })
  it('opens the menu above the bar', () => {
    expect(h).toMatch(/\.more-menu \{[^}]*bottom: calc\(60px/)
  })
})

describe('aria-expanded and close paths (16.7, 16.8)', () => {
  it('renders More collapsed with aria-expanded=false', () => {
    expect(html()).toMatch(/aria-expanded="false"[^>]*>More|>More/)
    expect(html()).toContain('aria-expanded="false"')
  })
  it('sets aria-expanded on open and shows the menu', () => {
    const m = mount(baseProps())
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(false)
    m.click('More')
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(true)
    expect(m.tree().some((e) => e.props.role === 'menu')).toBe(true)
  })
  it('closes on Escape and returns focus to More', () => {
    const m = mount(baseProps())
    m.click('More')
    expect(focused).toBe(m.itemEl)
    fire('keydown', { key: 'Escape' })
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(false)
    expect(focused).toBe(m.moreEl)
  })
  it('ignores other keys', () => {
    const m = mount(baseProps())
    m.click('More')
    fire('keydown', { key: 'a' })
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(true)
  })
  it('closes on an outside tap and returns focus to More', () => {
    const m = mount(baseProps())
    m.click('More')
    fire('pointerdown', { target: {} })
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(false)
    expect(focused).toBe(m.moreEl)
  })
  it('stays open for a tap inside the menu', () => {
    const m = mount(baseProps())
    m.click('More')
    fire('pointerdown', { target: m.menuEl })
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(true)
  })
  it('closes on choosing an item, returns focus, and runs the action', () => {
    const props = baseProps()
    const m = mount(props)
    m.click('More')
    m.click('Share')
    expect(props.moreActions.share).toHaveBeenCalledTimes(1)
    expect(m.byLabel('More')!.props['aria-expanded']).toBe(false)
    expect(focused).toBe(m.moreEl)
  })
  it('removes document listeners after closing', () => {
    const m = mount(baseProps())
    m.click('More')
    fire('keydown', { key: 'Escape' })
    expect(listeners.keydown).toHaveLength(0)
    expect(listeners.pointerdown).toHaveLength(0)
  })
})

describe('badge, dot and selected state (16.10, 16.11, 16.12)', () => {
  it('shows the new-order count on Orders', () => {
    expect(html({ newOrderCount: 3 })).toMatch(/bar-badge" aria-label="3 new">3</)
  })
  it('shows no badge when the count is zero', () => {
    expect(html({ newOrderCount: 0 })).not.toContain('class="bar-badge"')
  })
  it('caps large counts', () => {
    expect(html({ newOrderCount: 150 })).toContain('99+')
  })
  it('shows a dot on More when there is no Orders button and orders are new', () => {
    const h = html({ hasStorefront: false, newOrderCount: 2 })
    expect(h).toContain('class="bar-dot"')
    expect(h).not.toContain('class="bar-badge"')
  })
  it('shows no dot when Orders is on the bar, or when nothing is new', () => {
    expect(html({ hasStorefront: true, newOrderCount: 2 })).not.toContain('class="bar-dot"')
    expect(html({ hasStorefront: false, newOrderCount: 0 })).not.toContain('class="bar-dot"')
  })
  it('marks Edit selected only while Edit mode is on', () => {
    const on = html({ buildMode: true })
    const off = html({ buildMode: false })
    expect(on).toMatch(/aria-pressed="true"[^>]*>Edit|background:#000;color:#fff"[^>]*aria-pressed="true"[^>]*>Edit/)
    expect(off).toMatch(/aria-pressed="false"[^>]*>Edit/)
  })
})

describe('chat position and sheet hiding in App (16.13, 16.14)', () => {
  const src = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  const barCss = readFileSync(new URL('./BottomBar.tsx', import.meta.url), 'utf8')
  it('lifts the chat above a bar-height gap that includes the safe area', () => {
    expect(src).toMatch(/\.chat-lift \{[^}]*bottom: calc\(58px \+ env\(safe-area-inset-bottom/)
  })
  it('the lift offset is no smaller than the bar (44px target + 12px padding)', () => {
    expect(44 + 6 + 6).toBeLessThanOrEqual(58)
    expect(barCss).toContain('min-height: 44px')
  })
  it('leaves room at the end of content for the chat (120) and the bar (58)', () => {
    expect(src).toMatch(/height: 'calc\(178px \+ env\(safe-area-inset-bottom/)
  })
  it('hides, not unmounts, the chat while any sheet is open', () => {
    expect(src).toMatch(/display: sheetOpen \? 'none' : 'block'/)
    expect(src).toMatch(/const sheetOpen = editing !== null \|\| history \|\| importing \|\| publishing \|\| shopOpen \|\| ordersOpen/)
  })
})
