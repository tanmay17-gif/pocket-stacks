import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, RefObject } from 'react'
import {
  cardPositionText,
  flip,
  isFlipExempt,
  swipeDirection,
  type FlipDirection,
} from './flipController'

export interface UseFlipOptions {
  /**
   * Also listen for ArrowLeft and ArrowRight on `document`, so keys work with nothing focused.
   * Opt-in. When several stacks ask for it, only the most recently mounted one reacts.
   */
  documentKeys?: boolean
}

// Stacks that listen on `document`. Only the last one reacts, so two stacks never flip together.
const documentOwners: symbol[] = []

const RADIO_SELECTOR = '[role="radiogroup"], [role="radio"], input[type="radio"]'

function inRadioGroup(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false
  const el = target as { closest?: unknown }
  return typeof el.closest === 'function' && (el as Element).closest(RADIO_SELECTOR) !== null
}

function isEditable(target: EventTarget | null): boolean {
  return typeof target === 'object' && target !== null && (target as { isContentEditable?: boolean }).isContentEditable === true
}

export interface UseFlipResult {
  /** Current Card_Index, always 0 to size-1 (0 when size is 0). */
  index: number
  next: () => void
  prev: () => void
  /** Jump straight to a Card (for example from an index tab). Out-of-range values are ignored. */
  goTo: (target: number) => void
  /** Tap on the visible edge of the previous or next Card. */
  edgeTap: (side: 'prev' | 'next') => void
  /** Text for the polite live region, for example "Card 3 of 7". */
  liveText: string
  /** Attach to the heading of the Top_Card. Give it tabIndex={-1}. */
  headingRef: RefObject<HTMLElement | null>
  /** Spread on the element that holds the stack. */
  containerProps: {
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: (e: PointerEvent<HTMLElement>) => void
    onPointerCancel: () => void
  }
}

/**
 * Holds the Card_Index and the Flip inputs: ArrowLeft and ArrowRight, swipe and
 * edge taps. Keys and swipes that start in a Flip_Exempt_Element cause no Flip.
 * After a Flip, focus moves to the heading of the new Top_Card.
 */
export function useFlip(size: number, options: UseFlipOptions = {}): UseFlipResult {
  const documentKeys = options.documentKeys === true
  const count = Number.isFinite(size) && size >= 1 ? Math.floor(size) : 0
  const [raw, setRaw] = useState(0)
  const index = count === 0 ? 0 : Math.min(Math.max(raw, 0), count - 1)

  const headingRef = useRef<HTMLElement | null>(null)
  const flipped = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  const go = useCallback(
    (dir: FlipDirection) => {
      if (count === 0) return
      flipped.current = true
      setRaw((cur) => flip(Math.min(Math.max(cur, 0), count - 1), count, dir))
    },
    [count],
  )

  // Focus moves only after a Flip, never on first render.
  useEffect(() => {
    if (!flipped.current) return
    headingRef.current?.focus()
  }, [index])

  const goTo = useCallback(
    (target: number) => {
      if (count === 0 || !Number.isInteger(target) || target < 0 || target >= count) return
      flipped.current = true
      setRaw(target)
    },
    [count],
  )

  const handleKey = useCallback(
    (e: {
      key: string
      target: EventTarget | null
      defaultPrevented: boolean
      altKey: boolean
      ctrlKey: boolean
      metaKey: boolean
      preventDefault: () => void
    }) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (isFlipExempt(e.target) || inRadioGroup(e.target) || isEditable(e.target)) return
      // preventDefault marks the event as handled, so an outer stack skips it.
      e.preventDefault()
      go(e.key === 'ArrowRight' ? 'next' : 'prev')
    },
    [go],
  )

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      // A stack that listens on document handles keys there, once.
      if (documentKeys) return
      handleKey(e)
    },
    [documentKeys, handleKey],
  )

  useEffect(() => {
    if (!documentKeys || count === 0) return
    const owner = Symbol('flip')
    documentOwners.push(owner)
    const listener = (e: globalThis.KeyboardEvent) => {
      if (documentOwners[documentOwners.length - 1] !== owner) return
      handleKey(e)
    }
    document.addEventListener('keydown', listener)
    return () => {
      document.removeEventListener('keydown', listener)
      const at = documentOwners.indexOf(owner)
      if (at >= 0) documentOwners.splice(at, 1)
    }
  }, [documentKeys, count, handleKey])

  const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
    start.current = isFlipExempt(e.target) ? null : { x: e.clientX, y: e.clientY }
  }, [])

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const s = start.current
      start.current = null
      if (!s) return
      const dir = swipeDirection(e.clientX - s.x, e.clientY - s.y)
      if (dir) go(dir)
    },
    [go],
  )

  const onPointerCancel = useCallback(() => {
    start.current = null
  }, [])

  return {
    index,
    next: useCallback(() => go('next'), [go]),
    prev: useCallback(() => go('prev'), [go]),
    goTo,
    edgeTap: useCallback((side) => go(side), [go]),
    liveText: cardPositionText(index, count),
    headingRef,
    containerProps: { onKeyDown, onPointerDown, onPointerUp, onPointerCancel },
  }
}
