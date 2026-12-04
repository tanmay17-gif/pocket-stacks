import '@fontsource/inter/400.css'
import '@fontsource/inter/700.css'
import './landingStack.css'
import { Component, useLayoutEffect, useRef, type ErrorInfo, type ReactNode } from 'react'
import type { PocketStacksDB } from '../../data/db'
import { useFlip } from '../../flip/useFlip'
import type { SpeechRecognitionCtor } from '../speech'
import { BUILD_BOX_ID, SKIP_LINK_TEXT } from '../page/content'
import { CARD_COPY } from './cardCopy'
import { BuildBoxCard } from './cards/BuildBoxCard'
import { CreditsCard } from './cards/CreditsCard'
import { GalleryCard } from './cards/GalleryCard'
import { PrivacyCard } from './cards/PrivacyCard'
import { SayDemoCard } from './cards/SayDemoCard'
import { StoryCard } from './cards/StoryCard'
import { ThemeDemoCard } from './cards/ThemeDemoCard'

export interface LandingStackProps {
  db: PocketStacksDB
  /** An app was built from the Build_Box. */
  onCreated: (stackId: string, message?: string) => void
  /** A Gallery business was opened. */
  onOpenStack: (stackId: string) => void
  /** "Open my apps" was tapped. The caller sets the Returning_Flag. */
  onOpenMyApps: () => void
  /** Test override for the online state. */
  online?: boolean
  /** Test override for speech support. null means none. */
  speech?: SpeechRecognitionCtor | null
}

/** Short index-tab labels (chrome, not Card_Copy), one per Card key. */
export const TAB_LABELS: Record<string, string> = {
  buildBox: 'Build',
  sayDemo: 'Say',
  themeDemo: 'Look',
  gallery: 'Start',
  story: 'Story',
  privacy: 'Privacy',
  credits: 'Credits',
}
/** How many card edges show behind the Top_Card, at most. */
export const PILE_EDGES = 4

const CARD_ERROR_TEXT = 'This card could not load. The other cards still work.'
const HEADING_SELECTOR = '[data-card-heading], h1, h2'

/** Keeps one broken Card from taking down the others or "Open my apps". */
class CardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Nothing is logged: a Card holds typed words.
  }
  render() {
    if (this.state.failed) {
      return (
        <p role="status" className="ls-note ls-card__error">
          {CARD_ERROR_TEXT}
        </p>
      )
    }
    return this.props.children
  }
}

/**
 * The first-visit stack of Cards. Every Card stays mounted, so Card state (Build_Box words, chosen chip,
 * send, offline and failure state) lives in this component tree and survives a Flip away and back.
 * Non-top Cards are `inert` and hidden. Vertical scroll is left to the browser (`touch-action: pan-y`).
 * Makes no network request on load.
 */
export function LandingStack({ db, onCreated, onOpenStack, onOpenMyApps, online, speech }: LandingStackProps) {
  const cards: { key: string; label: string; body: ReactNode }[] = [
    { key: 'buildBox', label: CARD_COPY.buildBox.heading, body: <BuildBoxCard db={db} onCreated={onCreated} online={online} speech={speech} /> },
    { key: 'sayDemo', label: CARD_COPY.sayDemo.heading, body: <SayDemoCard /> },
    { key: 'themeDemo', label: CARD_COPY.themeDemo.heading, body: <ThemeDemoCard /> },
    { key: 'gallery', label: CARD_COPY.gallery.heading, body: <GalleryCard db={db} onOpenStack={onOpenStack} /> },
    { key: 'story', label: CARD_COPY.story.heading, body: <StoryCard /> },
    { key: 'privacy', label: CARD_COPY.privacy.heading, body: <PrivacyCard /> },
    { key: 'credits', label: CARD_COPY.credits.heading, body: <CreditsCard /> },
  ]
  const size = cards.length
  const flip = useFlip(size, { documentKeys: true })
  const { index, headingRef } = flip
  const topRef = useRef<HTMLElement | null>(null)

  // Point headingRef at the heading of the Top_Card before useFlip moves focus.
  useLayoutEffect(() => {
    const heading = topRef.current?.querySelector<HTMLElement>(HEADING_SELECTOR) ?? null
    if (heading && heading.getAttribute('tabindex') === null) heading.setAttribute('tabindex', '-1')
    headingRef.current = heading
  }, [index, headingRef])

  const skip = (e: React.MouseEvent) => {
    e.preventDefault()
    const box = document.getElementById(BUILD_BOX_ID)
    if (box && !box.closest('[inert]')) box.focus()
    else headingRef.current?.focus()
  }

  // The next Cards in the pile, each with an index tab.
  const edges = Math.min(PILE_EDGES, size - 1)
  const tabs = Array.from({ length: Math.max(0, edges) }, (_, k) => {
    const target = (index + 1 + k) % size
    return { target, key: cards[target].key, short: TAB_LABELS[cards[target].key] ?? cards[target].label }
  })

  return (
    <div className="ls">
      <a href={`#${BUILD_BOX_ID}`} className="ls-skip" onClick={skip}>
        {SKIP_LINK_TEXT}
      </a>
      <div className="ls-head">
        <button type="button" className="ls-btn ls-open" onClick={onOpenMyApps}>
          Open my apps
        </button>
      </div>
      <div className="ls-stack" {...flip.containerProps}>
        <div className="ls-frame">
          {tabs.map((_, k) => (
            <span key={k} className="ls-pile__layer" style={{ ['--k' as string]: k + 1 }} aria-hidden="true" />
          ))}
          <div className="ls-deck">
            {cards.map((card, i) => {
              const isTop = i === index
              return (
                <section
                  key={card.key}
                  ref={isTop ? topRef : undefined}
                  className="ls-card"
                  role="group"
                  aria-roledescription="card"
                  aria-label={card.label}
                  data-pos={isTop ? 'top' : i < index ? 'before' : 'after'}
                  data-card={card.key}
                  inert={!isTop}
                >
                  <div className="ls-card__main">
                    <CardBoundary>{card.body}</CardBoundary>
                  </div>
                </section>
              )
            })}
          </div>
          <div className="ls-bar">
            <button type="button" className="ls-curl ls-curl--prev" aria-label="Previous card" onClick={flip.prev}>
              <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false">
                <path className="ls-curl__fill" d="M0 0 L0 44 L44 44 Z" />
                <path className="ls-curl__line" d="M0 0 L44 44 M0 44 L44 44" />
                <path className="ls-curl__ink" d="M14 30 L22 24 L22 36 Z" />
              </svg>
            </button>
            <span className="ls-bar__pos" aria-hidden="true">
              {index + 1} / {size}
            </span>
            <button type="button" className="ls-curl ls-curl--next" aria-label="Next card" onClick={flip.next}>
              <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false">
                <path className="ls-curl__fill" d="M44 0 L44 44 L0 44 Z" />
                <path className="ls-curl__line" d="M44 0 L0 44 M0 44 L44 44" />
                <path className="ls-curl__ink" d="M30 30 L22 24 L22 36 Z" />
              </svg>
            </button>
          </div>
        </div>
        <div className="ls-tabs" role="group" aria-label="Cards in the pile">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className="ls-tab"
              data-target={t.key}
              aria-label={`Go to ${t.short} card, ${t.target + 1} of ${size}`}
              onClick={() => flip.goTo(t.target)}
            >
              {t.short}
            </button>
          ))}
        </div>
      </div>
      <p role="status" aria-live="polite" className="ls-visually-hidden">
        {flip.liveText}
      </p>
    </div>
  )
}
export default LandingStack
