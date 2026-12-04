// Pure Flip rules shared by the Landing_Stack, the `stack` Composition and the Home_Deck.

export type FlipDirection = 'next' | 'prev'

/** Minimum horizontal travel, in px, for a swipe to count as a Flip. */
export const SWIPE_MIN_PX = 48

/**
 * Moves the Card_Index one step with wrap-around. The result is always an
 * integer from 0 to size-1. A size below 1 returns 0.
 */
export function flip(index: number, size: number, dir: FlipDirection): number {
  if (!Number.isFinite(size) || size < 1) return 0
  const n = Math.floor(size)
  const start = Number.isFinite(index) ? Math.floor(index) : 0
  const from = ((start % n) + n) % n
  const step = dir === 'next' ? 1 : -1
  return (((from + step) % n) + n) % n
}

/** Text for the polite live region, with a 1-based position. */
export function cardPositionText(index: number, size: number): string {
  const n = Math.max(0, Math.floor(size))
  return `Card ${n === 0 ? 0 : index + 1} of ${n}`
}

// Elements that keep their own key and pointer behaviour.
const EXEMPT_SELECTOR = [
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="option"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="scrollbar"]',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="menuitem"]',
].join(',')

/** True when the target is a Flip_Exempt_Element or sits inside one. */
export function isFlipExempt(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false
  const el = target as { closest?: unknown }
  if (typeof el.closest !== 'function') return false
  return (el as Element).closest(EXEMPT_SELECTOR) !== null
}

/**
 * Maps a pointer travel to a Flip. Needs at least 48 px of horizontal travel
 * that is larger than the vertical travel. Leftward travel (dx < 0) is next.
 */
export function swipeDirection(dx: number, dy: number): FlipDirection | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null
  if (Math.abs(dx) < SWIPE_MIN_PX) return null
  if (Math.abs(dx) <= Math.abs(dy)) return null
  return dx < 0 ? 'next' : 'prev'
}
