import { useEffect, useRef, useState } from 'react'
import { getOrCreateDeviceToken } from '../ai/deviceToken'
import { withOnlineGuard, withRateLimitGuard } from '../ai/guard'
import { createdMessage, friendlyErrorText } from '../ai/messages'
import { createStackFromAI } from '../ai/pipeline'
import { fetchAndValidate } from '../ai/validate'
import type { PocketStacksDB } from '../data/db'
import { useOnlineStatus } from '../data/storage'
import { GALLERY, openGalleryBusiness } from '../landing/gallery'
import {
  getSpeechRecognition,
  startDictation,
  type Dictation,
  type SpeechRecognitionCtor,
} from '../landing/speech'

export const LANDING_HEADLINE = 'Say what your business does. Get your app and shop.'
export const LANDING_OFFLINE_MESSAGE = 'Offline: using works, AI editing paused.'
export const BUILD_BOX_LABEL = 'What does your business do?'
export const BUILD_BOX_PLACEHOLDER = 'For example: I run a café and want a menu and online orders.'
export const LANDING_PRIVACY_NOTE =
  'Your records stay on your phone. Only a shop you publish goes online. No account needed.'

export const EXAMPLE_CHIPS: readonly string[] = [
  'I run a café and want a menu, daily sales and a shop for orders.',
  'I am a tailor and need to track orders, measurements and due dates.',
  'I own a salon and want services, appointments and a booking shop.',
  'I have a grocery store and want a price list and home orders.',
]

export const LANDING_STEPS: readonly string[] = [
  'Say what you do',
  'Get your app and your shop',
  'Share the link on WhatsApp',
]

/** True when the Build_Box holds nothing but whitespace (REQ-1.18). */
export function isBuildBoxBlank(text: string): boolean {
  return text.trim() === ''
}

/** The Build_Box content after a chip is tapped: exactly the chip text (REQ-1.7). */
export function fillFromChip(_prior: string, chip: string): string {
  return chip
}

export interface LandingPageProps {
  db: PocketStacksDB
  /** An app was built from the Build_Box. */
  onCreated: (stackId: string, message?: string) => void
  /** A Gallery business was opened. */
  onOpenStack: (stackId: string) => void
  /** The "See my apps" link was tapped. */
  onSeeMyApps: () => void
  /** Test override for the online state. */
  online?: boolean
  /** Test override for speech support. null means none. */
  speech?: SpeechRecognitionCtor | null
}

const STYLE = `
.lp * { box-sizing: border-box; }
.lp { min-width: 0; font-size: 1rem; }
.lp button:focus-visible, .lp a:focus-visible, .lp textarea:focus-visible { outline: 3px solid #000; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .lp *, .lp *::before, .lp *::after { animation: none !important; transition: none !important; } }
`

const card = { background: '#fff', border: '2px solid #000', boxShadow: '3px 3px 0 #000', padding: 16 } as const
const body = { fontFamily: 'var(--font-body)', fontSize: '1rem', margin: 0, overflowWrap: 'anywhere' } as const
const h2 = { fontFamily: 'var(--font-pixel)', fontSize: '1rem', margin: '0 0 8px' } as const

export function LandingPage({ db, onCreated, onOpenStack, onSeeMyApps, online, speech }: LandingPageProps) {
  const onlineNow = useOnlineStatus()
  const isOnline = online ?? onlineNow
  const Speech = speech === undefined ? getSpeechRecognition() : (speech ?? undefined)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const dictationRef = useRef<Dictation | null>(null)

  useEffect(() => () => dictationRef.current?.stop(), [])

  const pickChip = (chip: string) => {
    setText((prior) => fillFromChip(prior, chip))
    boxRef.current?.focus()
  }

  const send = async () => {
    const words = text.trim()
    if (isBuildBoxBlank(text) || busy) return
    setBusy(true)
    setError(null)
    try {
      const deviceToken = await getOrCreateDeviceToken(db)
      const request = { mode: 'create', message: words } as const
      const stack = await withOnlineGuard(() =>
        withRateLimitGuard(() => fetchAndValidate(request, deviceToken), () => {}),
      )
      if (Array.isArray(stack)) throw new Error('Unexpected edit response')
      const id = await createStackFromAI(stack, db)
      onCreated(id, createdMessage(stack))
    } catch (err) {
      const message = friendlyErrorText(err)
      // The offline message replaces any AI error while the device is offline (REQ-1.17).
      setError(typeof navigator !== 'undefined' && navigator.onLine === false ? LANDING_OFFLINE_MESSAGE : message)
    } finally {
      setBusy(false)
    }
  }

  const toggleMic = () => {
    if (listening) {
      dictationRef.current?.stop()
      return
    }
    if (!Speech) return
    setListening(true)
    const d = startDictation(
      Speech,
      (spoken) => setText(spoken),
      () => {
        setListening(false)
        dictationRef.current = null
      },
    )
    if (d) dictationRef.current = d
    else setListening(false)
  }

  const openBusiness = async (index: number) => {
    const entry = GALLERY[index]
    if (!entry) return
    setError(null)
    try {
      onOpenStack(await openGalleryBusiness(db, entry))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this app. Please try again.')
    }
  }

  const shownError = !isOnline ? LANDING_OFFLINE_MESSAGE : error

  return (
    <div className="lp" style={{ display: 'flex', flexDirection: 'column', gap: 16, width: '100%', minWidth: 0 }}>
      <style>{STYLE}</style>
      <section style={card}>
        <h1 className="font-pixel" style={{ margin: '0 0 12px', fontSize: '1.4rem', lineHeight: 1.3, overflowWrap: 'anywhere' }}>
          {LANDING_HEADLINE}
        </h1>
        <label htmlFor="build-box" className="font-body" style={{ display: 'block', fontSize: '1rem', marginBottom: 4 }}>
          {BUILD_BOX_LABEL}
        </label>
        <textarea
          id="build-box"
          ref={boxRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={BUILD_BOX_PLACEHOLDER}
          rows={3}
          style={{
            width: '100%',
            minHeight: 44,
            border: '2px solid #000',
            borderRadius: 0,
            padding: '8px 12px',
            fontFamily: 'var(--font-body)',
            fontSize: '1rem',
            resize: 'none',
          }}
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          <button
            type="button"
            className="retro-btn"
            disabled={isBuildBoxBlank(text) || busy || !isOnline}
            onClick={() => void send()}
            style={{ minHeight: 44, minWidth: 44 }}
          >
            {busy ? 'Building…' : 'Send'}
          </button>
          {Speech !== undefined && (
            <button
              type="button"
              className="retro-btn"
              aria-label={listening ? 'Stop listening' : 'Start voice input'}
              aria-pressed={listening}
              disabled={busy}
              onClick={toggleMic}
              style={{ minHeight: 44, minWidth: 44, background: listening ? '#000' : '#fff', color: listening ? '#fff' : '#000' }}
            >
              Mic
            </button>
          )}
        </div>
        {shownError !== null && (
          <p role="status" className="font-body" style={{ ...body, marginTop: 8 }}>
            {shownError}
          </p>
        )}
        <ul aria-label="Examples" style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {EXAMPLE_CHIPS.map((chip) => (
            <li key={chip}>
              <button
                type="button"
                className="retro-btn"
                onClick={() => pickChip(chip)}
                style={{ width: '100%', minHeight: 44, textAlign: 'left', padding: '8px 12px', fontFamily: 'var(--font-body)', fontSize: '1rem' }}
              >
                {chip}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section style={card} aria-labelledby="lp-gallery">
        <h2 id="lp-gallery" style={h2}>TRY ONE NOW</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {GALLERY.map((g, i) => (
            <li key={g.id}>
              <button
                type="button"
                className="retro-btn"
                onClick={() => void openBusiness(i)}
                style={{ width: '100%', minHeight: 44, textAlign: 'left', padding: '8px 12px', display: 'flex', gap: 12, alignItems: 'center' }}
              >
                <span aria-hidden="true" style={{ fontSize: '1.5rem' }}>{g.icon}</span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontFamily: 'var(--font-pixel)' }}>{g.name}</span>
                  <span style={{ display: 'block', fontFamily: 'var(--font-body)', fontSize: '1rem' }}>{g.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section style={card} aria-labelledby="lp-how">
        <h2 id="lp-how" style={h2}>HOW IT WORKS</h2>
        <ol style={{ margin: 0, paddingLeft: 24, fontFamily: 'var(--font-body)', fontSize: '1rem' }}>
          {LANDING_STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>

      <p className="font-body" style={{ ...body, background: '#fff', border: '2px solid #000', padding: 12 }}>
        {LANDING_PRIVACY_NOTE}
      </p>

      <a
        href="#apps"
        className="font-body"
        onClick={(e) => {
          e.preventDefault()
          onSeeMyApps()
        }}
        style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, minWidth: 44, color: '#000', fontSize: '1rem', textDecoration: 'underline' }}
      >
        See my apps
      </a>
    </div>
  )
}
