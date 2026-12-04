import { useEffect, useRef, useState } from 'react'
import './homeDeck.css'

/** One saved app as the deck needs it. A StackRow satisfies this shape. */
export interface HomeDeckApp {
  id: string
  name: string
}

export interface HomeDeckProps {
  /** Saved apps in the order the Home_Screen shows today. */
  stacks: readonly HomeDeckApp[]
  /** The existing open handler (`onOpen` of HomeScreen). Called after the flip animation. */
  onOpen: (id: string) => void
}

/** Must match the transition length in homeDeck.css (150 to 300 ms, Requirement 1.15). */
const FLIP_MS = 220

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

/**
 * Home_Deck (Requirements 7.1, 7.2, 7.3, 7.5): saved apps as a fanned deck of 1-bit cards.
 * Keeps list semantics (`ul > li`) in the order given. Each card is one 44 px button that plays
 * a CSS flip and then calls `onOpen`. Under Reduced_Motion it calls `onOpen` at once.
 */
export function HomeDeck({ stacks, onOpen }: HomeDeckProps) {
  const [openingId, setOpeningId] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )

  const open = (id: string): void => {
    if (openingId !== null) return
    if (prefersReducedMotion()) {
      onOpen(id)
      return
    }
    setOpeningId(id)
    timer.current = setTimeout(() => {
      timer.current = null
      setOpeningId(null)
      onOpen(id)
    }, FLIP_MS)
  }

  if (stacks.length === 0) {
    return (
      <p className="font-body ps-deck__empty">No apps yet. Describe one in the box below.</p>
    )
  }

  return (
    <ul className="ps-deck" aria-label="Your apps">
      {stacks.map((s, i) => (
        <li key={s.id} className="ps-deck__item" data-fan={i % 4}>
          <button
            type="button"
            className={`ps-deck__card${openingId === s.id ? ' ps-deck__card--opening' : ''}`}
            onClick={() => open(s.id)}
            disabled={openingId !== null && openingId !== s.id}
          >
            <span className="ps-deck__tab">
              <svg className="ps-deck__corner" viewBox="0 0 8 8" width="12" height="12" aria-hidden="true" focusable="false">
                <path d="M0 0h8v2H2v6H0z" fill="currentColor" />
              </svg>
              <span className="font-body ps-deck__name">{s.name}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
