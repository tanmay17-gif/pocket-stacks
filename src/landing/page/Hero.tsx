import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getOrCreateDeviceToken } from '../../ai/deviceToken'
import { withOnlineGuard, withRateLimitGuard } from '../../ai/guard'
import { createdMessage } from '../../ai/messages'
import { createStackFromAI } from '../../ai/pipeline'
import { fetchAndValidate } from '../../ai/validate'
import type { PocketStacksDB } from '../../data/db'
import { useOnlineStatus } from '../../data/storage'
import { getSpeechRecognition, startDictation, type Dictation, type SpeechRecognitionCtor } from '../speech'
import {
  BUILD_BOX_ID,
  BUILD_BOX_LABEL,
  BUILD_BOX_PLACEHOLDER,
  EXAMPLE_CHIPS,
  isBuildBoxBlank,
  LANDING_AI_FAILED_MESSAGE,
  LANDING_HEADLINE,
  LANDING_OFFLINE_MESSAGE,
} from './content'

export interface HeroProps {
  db: PocketStacksDB
  /** An app was built from the Build_Box. The caller sets the Returning_Flag (REQ-3.6). */
  onCreated: (stackId: string, message?: string) => void
  /** Slot for the Phone_Mockup (task 7.2). Sits beside the text from 900 px. */
  visual?: ReactNode
  /** Test override for the online state. */
  online?: boolean
  /** Test override for speech support. null means none. */
  speech?: SpeechRecognitionCtor | null
}

export function Hero({ db, onCreated, visual, online, speech }: HeroProps) {
  const onlineNow = useOnlineStatus()
  const isOnline = online ?? onlineNow
  const Speech = speech === undefined ? getSpeechRecognition() : (speech ?? undefined)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [listening, setListening] = useState(false)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const dictationRef = useRef<Dictation | null>(null)

  useEffect(() => () => dictationRef.current?.stop(), [])

  // A chip fills the box and moves focus. It sends nothing (REQ-3.5).
  const pickChip = (chip: string) => {
    setText(chip)
    setFailed(false)
    boxRef.current?.focus()
  }

  const send = async () => {
    const words = text.trim()
    if (words === '' || busy || !isOnline) return
    setBusy(true)
    setFailed(false)
    try {
      const deviceToken = await getOrCreateDeviceToken(db)
      const request = { mode: 'create', message: words } as const
      const stack = await withOnlineGuard(() =>
        withRateLimitGuard(() => fetchAndValidate(request, deviceToken), () => {}),
      )
      if (Array.isArray(stack)) throw new Error('Unexpected edit response')
      const id = await createStackFromAI(stack, db)
      onCreated(id, createdMessage(stack))
    } catch {
      // The typed words stay in the box so a retry needs no retyping (REQ-3.9).
      setFailed(true)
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

  return (
    <section className="lp-hero" aria-labelledby="lp-hero-title">
      <div className="lp-hero__text">
        <h1 id="lp-hero-title" tabIndex={-1} className="lp-h1">
          {LANDING_HEADLINE}
        </h1>
        <label htmlFor={BUILD_BOX_ID} className="lp-label">
          {BUILD_BOX_LABEL}
        </label>
        <textarea
          id={BUILD_BOX_ID}
          ref={boxRef}
          className="lp-textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={BUILD_BOX_PLACEHOLDER}
          rows={3}
        />
        <div className="lp-row">
          <button
            type="button"
            className="lp-btn lp-btn--primary"
            disabled={isBuildBoxBlank(text) || busy || !isOnline}
            onClick={() => void send()}
          >
            {busy ? 'Building…' : 'Build my shop'}
          </button>
          {Speech !== undefined && (
            <button
              type="button"
              className="lp-btn"
              aria-label={listening ? 'Stop listening' : 'Start voice input'}
              aria-pressed={listening}
              disabled={busy}
              onClick={toggleMic}
            >
              <span aria-hidden="true">🎤</span> {listening ? 'Listening…' : 'Speak'}
            </button>
          )}
        </div>
        {!isOnline ? (
          <p role="status" className="lp-note">
            {LANDING_OFFLINE_MESSAGE}
          </p>
        ) : failed ? (
          <p role="status" className="lp-note">
            {LANDING_AI_FAILED_MESSAGE}{' '}
            <button type="button" className="lp-btn" disabled={busy} onClick={() => void send()}>
              Try again
            </button>
          </p>
        ) : null}
        <ul aria-label="Examples to try" className="lp-chips">
          {EXAMPLE_CHIPS.map((chip) => (
            <li key={chip}>
              <button type="button" className="lp-chip" onClick={() => pickChip(chip)}>
                {chip}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="lp-hero__visual">{visual}</div>
    </section>
  )
}
