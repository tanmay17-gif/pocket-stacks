import { useCallback, useEffect, useRef, useState } from 'react'
import { Illustration } from '../../../art/illustrations/Illustration'
import './cards.css'
import { getOrCreateDeviceToken } from '../../../ai/deviceToken'
import {
  AIDailyCapError,
  AIRateLimitedError,
  AI_DAILY_CAP_MESSAGE,
  AI_RATE_LIMIT_MESSAGE,
  RateLimitError,
} from '../../../ai/client'
import { withOnlineGuard, withRateLimitGuard } from '../../../ai/guard'
import { createdMessage } from '../../../ai/messages'
import { createStackFromAI } from '../../../ai/pipeline'
import { fetchAndValidate } from '../../../ai/validate'
import type { PocketStacksDB } from '../../../data/db'
import { useOnlineStatus } from '../../../data/storage'
import { getSpeechRecognition, startDictation, type Dictation, type SpeechRecognitionCtor } from '../../speech'
import {
  BUILD_BOX_ID,
  BUILD_BOX_LABEL,
  BUILD_BOX_PLACEHOLDER,
  EXAMPLE_CHIPS,
  isBuildBoxBlank,
  LANDING_AI_FAILED_MESSAGE,
  LANDING_HEADLINE,
  LANDING_OFFLINE_MESSAGE,
} from '../../page/content'

export interface BuildBoxCardProps {
  db: PocketStacksDB
  /** An app was built from the Build_Box. The caller sets the Returning_Flag. */
  onCreated: (stackId: string, message?: string) => void
  /** Test override for the online state. */
  online?: boolean
  /** Test override for speech support. null means none. */
  speech?: SpeechRecognitionCtor | null
}

/**
 * Card 1: the Build_Box. The build and speech logic moved here from `Hero.tsx` with every behaviour of
 * landing-alerts-remix 3.1 to 3.9 kept. The Landing_Stack keeps this Card mounted (hidden and inert when
 * it is not the Top_Card), so the typed words, chosen chip and send, offline and failure state survive a Flip.
 * The heading is the page `h1` and takes focus when the Card becomes the Top_Card (`data-card-heading`).
 */
export function BuildBoxCard({ db, onCreated, online, speech }: BuildBoxCardProps) {
  const onlineNow = useOnlineStatus()
  const isOnline = online ?? onlineNow
  const Speech = speech === undefined ? getSpeechRecognition() : (speech ?? undefined)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // The note under the button after a failed build. null means no failure to show.
  const [failure, setFailure] = useState<string | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])
  useEffect(() => clearTimer, [clearTimer])
  const startCountdown = useCallback(
    (seconds: number) => {
      clearTimer()
      setCountdown(seconds)
      let remaining = seconds
      timerRef.current = setInterval(() => {
        remaining -= 1
        if (remaining <= 0) {
          clearTimer()
          setCountdown(null)
        } else {
          setCountdown(remaining)
        }
      }, 1000)
    },
    [clearTimer],
  )
  const [listening, setListening] = useState(false)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const dictationRef = useRef<Dictation | null>(null)

  useEffect(() => () => dictationRef.current?.stop(), [])

  // A chip fills the box and moves focus. It sends nothing (REQ-3.5).
  const pickChip = (chip: string) => {
    setText(chip)
    setFailure(null)
    boxRef.current?.focus()
  }

  const send = async () => {
    const words = text.trim()
    if (words === '' || busy || !isOnline || countdown !== null) return
    setBusy(true)
    setFailure(null)
    try {
      const deviceToken = await getOrCreateDeviceToken(db)
      const request = { mode: 'create', message: words } as const
      const stack = await withOnlineGuard(() =>
        withRateLimitGuard(() => fetchAndValidate(request, deviceToken), startCountdown),
      )
      if (Array.isArray(stack)) throw new Error('Unexpected edit response')
      const id = await createStackFromAI(stack, db)
      onCreated(id, createdMessage(stack))
    } catch (err) {
      // The typed words stay in the box so a retry needs no retyping (REQ-3.9).
      clearTimer()
      setCountdown(null)
      if (err instanceof AIDailyCapError) setFailure(AI_DAILY_CAP_MESSAGE)
      else if (err instanceof RateLimitError || err instanceof AIRateLimitedError) setFailure(AI_RATE_LIMIT_MESSAGE)
      else setFailure(LANDING_AI_FAILED_MESSAGE)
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
    <div className="ls-build ls-card__split">
      <div className="ls-card__text">
      <h1 id="ls-card-build-title" data-card-heading tabIndex={-1} className="ls-card__title">
        {LANDING_HEADLINE}
      </h1>
      <label htmlFor={BUILD_BOX_ID} className="ls-label">
        {BUILD_BOX_LABEL}
      </label>
      <textarea
        id={BUILD_BOX_ID}
        ref={boxRef}
        className="ls-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={BUILD_BOX_PLACEHOLDER}
        rows={3}
      />
      <div className="ls-row">
        <button
          type="button"
          className="ls-btn ls-btn--primary ls-btn--block"
          disabled={isBuildBoxBlank(text) || busy || !isOnline}
          onClick={() => void send()}
        >
          {busy ? 'Building…' : 'Build my shop'}
        </button>
        {Speech !== undefined && (
          <button
            type="button"
            className="ls-btn"
            aria-label={listening ? 'Stop listening' : 'Start voice input'}
            aria-pressed={listening}
            disabled={busy}
            onClick={toggleMic}
          >
            {listening ? 'Listening…' : 'Speak'}
          </button>
        )}
      </div>
      {!isOnline ? (
        <p role="status" className="ls-note">
          {LANDING_OFFLINE_MESSAGE}
        </p>
      ) : countdown !== null ? (
        <p role="status" className="ls-note">
          {AI_RATE_LIMIT_MESSAGE} Retrying in {countdown} seconds…
        </p>
      ) : failure !== null ? (
        <p role="status" className="ls-note">
          {failure}{' '}
          <button type="button" className="ls-btn" disabled={busy} onClick={() => void send()}>
            Try again
          </button>
        </p>
      ) : null}
      <ul aria-label="Examples to try" className="ls-chips">
        {EXAMPLE_CHIPS.map((chip) => (
          <li key={chip}>
            <button type="button" className="ls-chip" onClick={() => pickChip(chip)}>
              {chip}
            </button>
          </li>
        ))}
      </ul>
      </div>
      <div className="ls-card__art">
        <Illustration scene="shop" />
      </div>
    </div>
  )
}

export default BuildBoxCard
