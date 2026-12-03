import { useEffect, useRef, useState } from 'react'
import {
  MOCKUP_ARIA_LABEL,
  MOCKUP_BADGE,
  MOCKUP_CARDS,
  MOCKUP_ORDER_TEXT,
  MOCKUP_SHOP_ITEMS,
  MOCKUP_SHOP_NAME,
  MOCKUP_WORDS,
  nextStepIndex,
  sceneNumber,
  STORY_STEPS,
} from './phoneMockupStory'

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'

function readReduced(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches
}

/** True while the visitor asks for Reduced_Motion. Follows changes of the setting. */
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

/** True while the tab is visible (REQ-4.5). */
function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

/** True while the element is in the viewport (REQ-4.6). Without IntersectionObserver it counts as visible. */
function useInViewport(ref: React.RefObject<HTMLElement | null>): boolean {
  const [inView, setInView] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1]
      if (last) setInView(last.isIntersecting)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return inView
}

/**
 * The Phone_Mockup (REQ-4). Drawn with HTML and CSS only. A timer walks through STORY_STEPS and the
 * CSS animates `transform` and `opacity` between them. The timer stops while the tab is hidden or the
 * phone is off screen. Under Reduced_Motion one static scene holds every part and no timer runs.
 * The whole thing is `role="img"` with one label, and its parts are hidden from assistive technology.
 */
export function PhoneMockup() {
  const ref = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const pageVisible = usePageVisible()
  const inView = useInViewport(ref)
  const [index, setIndex] = useState(0)
  const running = !reduced && pageVisible && inView

  useEffect(() => {
    if (!running) return
    const id = window.setTimeout(() => setIndex((i) => nextStepIndex(i)), STORY_STEPS[index].durationMs)
    return () => window.clearTimeout(id)
  }, [running, index])

  const step = STORY_STEPS[reduced ? STORY_STEPS.length - 1 : index]
  const scene = sceneNumber(step.scene)
  const words = reduced ? MOCKUP_WORDS.length : step.words
  const layer = (n: number) => (reduced || scene === n ? ' is-on' : '')

  return (
    <div
      ref={ref}
      className={`lp-phone${reduced ? ' is-static' : ''}`}
      role="img"
      aria-label={MOCKUP_ARIA_LABEL}
      data-scene={reduced ? 'static' : step.scene}
    >
      <div className="lp-phone__body" aria-hidden="true">
        <div className="lp-phone__notch" />
        <p className="lp-phone__sentence">
          {MOCKUP_WORDS.map((w, i) => (
            <span key={i} className={`lp-phone__word${i < words ? ' is-on' : ''}`}>
              {w}{' '}
            </span>
          ))}
        </p>
        <div className="lp-phone__stage">
          <ul className={`lp-phone__layer lp-phone__cards${layer(1)}`}>
            {MOCKUP_CARDS.map((c, i) => (
              <li key={c.label} className="lp-phone__card" style={{ transitionDelay: `${i * 120}ms` }}>
                <span className="lp-phone__emoji">{c.emoji}</span>
                {c.label}
              </li>
            ))}
          </ul>
          <div className={`lp-phone__layer lp-phone__shop${layer(2)}`}>
            <p className="lp-phone__shop-name">🛍️ {MOCKUP_SHOP_NAME}</p>
            <ul className="lp-phone__items">
              {MOCKUP_SHOP_ITEMS.map((it) => (
                <li key={it.name} className="lp-phone__item">
                  <span className="lp-phone__emoji">{it.emoji}</span>
                  {it.name}
                </li>
              ))}
            </ul>
          </div>
          <div className={`lp-phone__layer lp-phone__order${layer(3)}`}>
            <p className="lp-phone__toast">
              🔔 {MOCKUP_ORDER_TEXT}
              <span className="lp-phone__badge">{MOCKUP_BADGE}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PhoneMockup
