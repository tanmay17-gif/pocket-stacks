import { useEffect, useState, type CSSProperties } from 'react'
import { Illustration } from '../../../art/illustrations/Illustration'
import './cards.css'

/** Original Demo_Shop content, drawn in code. Not Card_Copy. No emoji, no raster file. */
const SAY_DEMO_SENTENCE: readonly string[] = ['I', 'bake', 'cakes', 'and', 'take', 'orders']
const SAY_DEMO_CARDS: readonly { name: string; price: string }[] = [
  { name: 'Lemon cake', price: '$18' },
  { name: 'Seed loaf', price: '$7' },
  { name: 'Cupcake box', price: '$12' },
]
const SAY_DEMO_LABEL = 'A sentence turns into three shop cards: lemon cake, seed loaf and cupcake box.'
const SAY_DEMO_HEADING = 'Say it. Get shop cards.'

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'
const WORD_COUNT = SAY_DEMO_SENTENCE.length
const CARD_COUNT = SAY_DEMO_CARDS.length
/** Ticks: 0..WORD_COUNT reveal words, then one card per tick, then hold, then restart. */
const HOLD_TICKS = 4
const LAST_TICK = WORD_COUNT + CARD_COUNT + HOLD_TICKS
const TICK_MS = 450
/** Within the 150 to 300 ms range of the stack. Only transform and opacity change. */
const FADE_MS = 250

/** What is visible at a tick. The final scene shows every word and card. */
function sceneAt(tick: number): { words: number; cards: number } {
  return {
    words: Math.min(Math.max(tick, 0), WORD_COUNT),
    cards: Math.min(Math.max(tick - WORD_COUNT, 0), CARD_COUNT),
  }
}

const FINAL_SCENE = { words: WORD_COUNT, cards: CARD_COUNT } as const

function readReduced(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readReduced)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(REDUCED_QUERY)
    const onChange = () => setReduced(mq.matches)
    onChange()
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])
  return reduced
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

function layerStyle(on: boolean, reduced: boolean, delayMs = 0): CSSProperties {
  return {
    opacity: on ? 1 : 0,
    transform: on ? 'translateY(0)' : 'translateY(12px)',
    transition: reduced ? 'none' : `transform ${FADE_MS}ms ease-out ${delayMs}ms, opacity ${FADE_MS}ms ease-out ${delayMs}ms`,
  }
}

export interface SayDemoCardProps {
  /** Test override for Reduced_Motion. */
  reducedMotion?: boolean
}

/**
 * Card 2: a sentence turns into shop cards. A timer steps through the scene and only `transform` and
 * `opacity` change. Under Reduced_Motion no timer runs and one static final scene shows. The picture is
 * one `role="img"` with a label; its parts are hidden from assistive technology.
 */
export function SayDemoCard({ reducedMotion }: SayDemoCardProps) {
  const queryReduced = useReducedMotion()
  const reduced = reducedMotion ?? queryReduced
  const visible = usePageVisible()
  const [tick, setTick] = useState(0)
  const running = !reduced && visible

  useEffect(() => {
    if (!running) return
    const id = window.setTimeout(() => setTick((t) => (t >= LAST_TICK ? 0 : t + 1)), TICK_MS)
    return () => window.clearTimeout(id)
  }, [running, tick])

  const scene = reduced ? FINAL_SCENE : sceneAt(tick)

  return (
    <div className="ls-say ls-card__split">
      <div className="ls-card__text">
      <h2 id="ls-card-say-title" data-card-heading tabIndex={-1} className="ls-card__title">
        {SAY_DEMO_HEADING}
      </h2>
      <div
        className={`ls-say__scene${reduced ? ' is-static' : ''}`}
        role="img"
        aria-label={SAY_DEMO_LABEL}
        data-scene={reduced ? 'static' : String(tick)}
      >
        <div aria-hidden="true">
          <p className="ls-say__sentence">
            {SAY_DEMO_SENTENCE.map((w, i) => (
              <span key={i} className="ls-say__word" style={{ opacity: i < scene.words ? 1 : 0, transition: 'none' }}>
                {w}{' '}
              </span>
            ))}
          </p>
          <ul className="ls-say__cards">
            {SAY_DEMO_CARDS.map((c, i) => (
              <li key={c.name} className="ls-say__card" style={layerStyle(i < scene.cards, reduced)}>
                <span className="ls-say__name">{c.name}</span>
                <span className="ls-say__price">{c.price}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      </div>
      <div className="ls-card__art">
        <Illustration scene="say" />
      </div>
    </div>
  )
}

export default SayDemoCard
