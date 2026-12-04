// @vitest-environment happy-dom
// Unit tests for useFlip (task 1.7).
// Requirements: 1.5, 1.7, 1.10
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFlip, type UseFlipResult } from './useFlip'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let latest: UseFlipResult

function Probe({ size, documentKeys }: { size: number; documentKeys?: boolean }) {
  latest = useFlip(size, { documentKeys })
  return createElement('h2', { ref: latest.headingRef, tabIndex: -1, id: 'heading' }, 'Top')
}

function mount(size: number, documentKeys = false) {
  act(() => {
    root.render(createElement(Probe, { size, documentKeys }))
  })
}

function docKey(k: string, target: EventTarget = document.body) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  })
}

function key(k: string, target: EventTarget) {
  const preventDefault = vi.fn()
  act(() => {
    latest.containerProps.onKeyDown({
      key: k,
      target,
      defaultPrevented: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      preventDefault,
    } as never)
  })
  return preventDefault
}

function swipe(target: EventTarget, dx: number, dy = 0) {
  act(() => {
    latest.containerProps.onPointerDown({ target, clientX: 200, clientY: 100 } as never)
  })
  act(() => {
    latest.containerProps.onPointerUp({ target, clientX: 200 + dx, clientY: 100 + dy } as never)
  })
}

function el(html: string): Element {
  const wrap = document.createElement('div')
  wrap.appendChild(document.createRange().createContextualFragment(html))
  document.body.appendChild(wrap)
  return wrap.firstElementChild as Element
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

describe('useFlip keys', () => {
  it('flips with ArrowRight and ArrowLeft from a plain element', () => {
    mount(5)
    const plain = el('<div>plain</div>')
    key('ArrowRight', plain)
    expect(latest.index).toBe(1)
    key('ArrowLeft', plain)
    expect(latest.index).toBe(0)
  })

  it.each([
    ['text input', '<input type="text" />'],
    ['button', '<button>Next</button>'],
    ['slider', '<input type="range" />'],
    ['role slider', '<div role="slider" tabindex="0"></div>'],
    ['child of a button', '<button><span>x</span></button>'],
  ])('causes no Flip when a key starts in a %s', (_name, html) => {
    mount(5)
    let target = el(html)
    if (target.tagName === 'BUTTON' && target.firstElementChild) target = target.firstElementChild
    const prevented = key('ArrowRight', target)
    expect(latest.index).toBe(0)
    expect(prevented).not.toHaveBeenCalled()
  })

  it('ignores other keys', () => {
    mount(5)
    key('Enter', el('<div></div>'))
    expect(latest.index).toBe(0)
  })
})

describe('useFlip swipe', () => {
  it('flips on a swipe of at least 48 px', () => {
    mount(5)
    const plain = el('<div></div>')
    swipe(plain, -48)
    expect(latest.index).toBe(1)
    swipe(plain, 48)
    expect(latest.index).toBe(0)
  })

  it('ignores a swipe under 48 px', () => {
    mount(5)
    swipe(el('<div></div>'), -47)
    expect(latest.index).toBe(0)
  })

  it('ignores a mostly vertical swipe', () => {
    mount(5)
    swipe(el('<div></div>'), -60, 80)
    expect(latest.index).toBe(0)
  })

  it.each([
    ['text input', '<input type="text" />'],
    ['button', '<button>Go</button>'],
    ['slider', '<input type="range" />'],
  ])('causes no Flip when a swipe starts in a %s', (_name, html) => {
    mount(5)
    swipe(el(html), -120)
    expect(latest.index).toBe(0)
  })

  it('drops a swipe after pointer cancel', () => {
    mount(5)
    const plain = el('<div></div>')
    act(() => latest.containerProps.onPointerDown({ target: plain, clientX: 200, clientY: 0 } as never))
    act(() => latest.containerProps.onPointerCancel())
    act(() => latest.containerProps.onPointerUp({ target: plain, clientX: 100, clientY: 0 } as never))
    expect(latest.index).toBe(0)
  })
})

describe('useFlip live region and focus', () => {
  it('reports the position text and updates on Flip', () => {
    mount(7)
    expect(latest.liveText).toBe('Card 1 of 7')
    act(() => latest.next())
    act(() => latest.next())
    expect(latest.liveText).toBe('Card 3 of 7')
    act(() => latest.edgeTap('prev'))
    expect(latest.liveText).toBe('Card 2 of 7')
  })

  it('wraps around and handles an empty stack', () => {
    mount(3)
    act(() => latest.prev())
    expect(latest.index).toBe(2)
    mount(0)
    expect(latest.index).toBe(0)
    expect(latest.liveText).toBe('Card 0 of 0')
  })

  it('moves focus to the heading after a Flip but not on first render', () => {
    mount(3)
    expect(document.activeElement).not.toBe(document.getElementById('heading'))
    act(() => latest.next())
    expect(document.activeElement).toBe(document.getElementById('heading'))
  })
})

describe('useFlip radio groups and goTo', () => {
  it.each([
    ['radio input', '<input type="radio" />'],
    ['radiogroup child', '<div role="radiogroup"><span>x</span></div>'],
    ['role radio', '<div role="radio" tabindex="0"></div>'],
  ])('causes no Flip when a key starts in a %s', (_name, html) => {
    mount(5)
    let target = el(html)
    if (target.getAttribute('role') === 'radiogroup') target = target.firstElementChild as Element
    key('ArrowRight', target)
    expect(latest.index).toBe(0)
  })

  it('jumps to a Card and ignores out-of-range targets', () => {
    mount(5)
    act(() => latest.goTo(3))
    expect(latest.index).toBe(3)
    act(() => latest.goTo(9))
    act(() => latest.goTo(-1))
    act(() => latest.goTo(1.5))
    expect(latest.index).toBe(3)
    expect(document.activeElement).toBe(document.getElementById('heading'))
  })
})

describe('useFlip documentKeys', () => {
  it('is off by default: a document key does nothing', () => {
    mount(5)
    docKey('ArrowRight')
    expect(latest.index).toBe(0)
  })

  it('flips from document keys with nothing focused when opted in', () => {
    mount(5, true)
    docKey('ArrowRight')
    expect(latest.index).toBe(1)
    docKey('ArrowLeft')
    expect(latest.index).toBe(0)
  })

  it('ignores inputs, radios and contenteditable on the document', () => {
    mount(5, true)
    docKey('ArrowRight', el('<input type="text" />'))
    docKey('ArrowRight', el('<input type="radio" />'))
    docKey('ArrowRight', el('<div role="radiogroup"><span id="rg">x</span></div>').firstElementChild!)
    docKey('ArrowRight', el('<div contenteditable="true"></div>'))
    expect(latest.index).toBe(0)
  })

  it('removes the listener on unmount', () => {
    mount(5, true)
    act(() => root.unmount())
    docKey('ArrowRight')
    root = createRoot(host)
    mount(5)
    expect(latest.index).toBe(0)
  })

  it('lets only one document-key stack react when two are mounted', () => {
    const seen: UseFlipResult[] = []
    function A() {
      seen[0] = useFlip(5, { documentKeys: true })
      return null
    }
    function B() {
      seen[1] = useFlip(5, { documentKeys: true })
      return null
    }
    act(() => root.render(createElement('div', null, createElement(A), createElement(B))))
    docKey('ArrowRight')
    expect([seen[0].index, seen[1].index].sort()).toEqual([0, 1])
  })

  it('does not let an outer document stack react to a nested stack that handled the key', () => {
    const seen: UseFlipResult[] = []
    function Inner() {
      seen[1] = useFlip(5)
      return createElement('div', { id: 'inner', tabIndex: 0, ...seen[1].containerProps }, 'inner')
    }
    function Outer() {
      seen[0] = useFlip(5, { documentKeys: true })
      return createElement('div', { ...seen[0].containerProps }, createElement(Inner))
    }
    act(() => root.render(createElement(Outer)))
    docKey('ArrowRight', document.getElementById('inner')!)
    expect(seen[1].index).toBe(1)
    expect(seen[0].index).toBe(0)
  })
})
