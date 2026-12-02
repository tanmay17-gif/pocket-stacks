import { useCallback, useEffect, useRef, useState } from 'react'
import { getOrCreateDeviceToken } from '../ai/deviceToken'
import { withOnlineGuard, withRateLimitGuard } from '../ai/guard'
import { createdMessage, editedMessage, friendlyErrorText } from '../ai/messages'
import { applyAIPatch, createStackFromAI } from '../ai/pipeline'
import { fetchAndValidate } from '../ai/validate'
import type { PocketStacksDB } from '../data/db'
import { getStack } from '../data/repositories/stacksRepo'
import { useOnlineStatus } from '../data/storage'
import { ChatMessage } from './ChatMessage'

export interface ChatEditorProps {
  /** null = no stack selected yet (create mode). */
  stackId: string | null
  db: PocketStacksDB
  /** `message` is what the chat said, so the screen that opens next can show it too. */
  onCreated?: (stackId: string, message?: string) => void
  onEdited?: () => void
}

type SpeechWindow = Window & {
  SpeechRecognition?: unknown
  webkitSpeechRecognition?: unknown
}

/** Browser speech-recognition constructor, or undefined when unsupported (REQ-5.7). */
export const SpeechRecognitionAPI: unknown =
  typeof window === 'undefined'
    ? undefined
    : ((window as SpeechWindow).SpeechRecognition ??
      (window as SpeechWindow).webkitSpeechRecognition)

interface MicButtonProps {
  isListening: boolean
  disabled: boolean
  onClick?: () => void
}

/** Mic toggle; colours invert while listening (DS-VOICE).  */
function MicButton({ isListening, disabled, onClick }: MicButtonProps) {
  return (
    <button
      type="button"
      className="retro-btn"
      aria-label={isListening ? 'Stop listening' : 'Start voice input'}
      aria-pressed={isListening}
      disabled={disabled}
      onClick={onClick}
      style={{
        minHeight: 44,
        minWidth: 44,
        background: isListening ? '#000' : '#fff',
        color: isListening ? '#fff' : '#000',
      }}
    >
      Mic
    </button>
  )
}

const PULSE_CSS = `
@keyframes chat-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
.chat-pulse { animation: chat-pulse 450ms steps(2, end) infinite; }
@media (prefers-reduced-motion: reduce) { .chat-pulse { animation: none; } }
`

interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

let messageCounter = 0
function makeMessage(role: 'user' | 'ai', text: string): ChatMessage {
  messageCounter += 1
  return { id: `m${Date.now()}-${messageCounter}`, role, text, timestamp: Date.now() }
}

/** Resends the last message after a failure. Disabled while offline. */
export function TryAgainButton({ onRetry, disabled }: { onRetry: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="retro-btn" disabled={disabled} onClick={onRetry} style={{ minHeight: 44, marginBottom: 8 }}>
      Try again
    </button>
  )
}

/** Persistent bottom chat drawer (DS-CHAT). */
export function ChatEditor({ stackId, db, onCreated, onEdited }: ChatEditorProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [minimised, setMinimised] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  /** The message to resend when the last request failed. */
  const [retryText, setRetryText] = useState<string | null>(null)
  const isOnline = useOnlineStatus()

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const addMessage = useCallback((role: 'user' | 'ai', text: string) => {
    setMessages((prev) => [...prev, makeMessage(role, text)])
  }, [])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(
    () => () => {
      clearTimer()
      recognitionRef.current?.stop()
    },
    [clearTimer],
  )

  const startCountdown = useCallback(
    (seconds: number) => {
      clearTimer()
      setCountdown(seconds)
      addMessage('ai', `The AI is busy. Retrying in ${seconds} seconds…`)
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
    [addMessage, clearTimer],
  )

  const send = async (text: string, echo: boolean) => {
    if (isLoading) return
    if (echo) {
      addMessage('user', text)
      setInput('')
    }
    setRetryText(null)
    setIsLoading(true)
    try {
      const deviceToken = await getOrCreateDeviceToken(db)
      let existing = undefined
      if (stackId !== null) {
        const row = await getStack(db, stackId)
        if (!row) throw new Error(`Stack not found: ${stackId}`)
        existing = row.stack
      }
      const request =
        existing !== undefined
          ? ({ mode: 'edit', message: text, stack: existing } as const)
          : ({ mode: 'create', message: text } as const)
      const result = await withOnlineGuard(() =>
        withRateLimitGuard(() => fetchAndValidate(request, deviceToken), startCountdown),
      )
      if (Array.isArray(result)) {
        if (stackId === null) throw new Error('Unexpected edit response')
        await applyAIPatch(stackId, result, db)
        addMessage('ai', editedMessage(result, existing))
        onEdited?.()
      } else {
        const newId = await createStackFromAI(result, db)
        const message = createdMessage(result)
        addMessage('ai', message)
        onCreated?.(newId, message)
      }
    } catch (err) {
      addMessage('ai', friendlyErrorText(err))
      setRetryText(text)
    } finally {
      setIsLoading(false)
    }
  }
  const handleSend = () => {
    const text = input.trim()
    if (text === '') return
    void send(text, true)
  }
  const toggleVoice = () => {
    if (isListening) {
      recognitionRef.current?.stop()
      return
    }
    const Ctor = SpeechRecognitionAPI as (new () => SpeechRecognitionLike) | undefined
    if (!Ctor) return
    const rec = new Ctor()
    rec.continuous = false
    rec.interimResults = false
    rec.onresult = (e) => {
      const transcript = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ')
        .trim()
      if (transcript !== '') setInput(transcript)
    }
    rec.onend = () => {
      setIsListening(false)
      recognitionRef.current = null
    }
    rec.onerror = () => {
      setIsListening(false)
      recognitionRef.current = null
    }
    recognitionRef.current = rec
    setIsListening(true)
    try {
      rec.start()
    } catch {
      setIsListening(false)
      recognitionRef.current = null
    }
  }

  const disabled = isLoading || !isOnline || countdown !== null
  const last = messages[messages.length - 1]

  const drawerStyle = {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    borderTop: '3px solid #000',
    background: '#fff',
    zIndex: 100,
  } as const

  if (minimised) {
    return (
      <section aria-label="AI chat" style={drawerStyle} data-stack-id={stackId ?? ''}>
        <button
          type="button"
          onClick={() => setMinimised(false)}
          aria-expanded={false}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            width: '100%',
            height: 44,
            padding: '0 12px',
            border: 0,
            background: '#fff',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <span style={{ fontFamily: 'var(--font-pixel)', fontSize: '0.75rem' }}>▲ Chat</span>
          <span
            style={{
              fontFamily: 'var(--font-body)',
              fontSize: '1rem',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {last?.text ?? ''}
          </span>
        </button>
      </section>
    )
  }

  return (
    <section aria-label="AI chat" style={drawerStyle} data-stack-id={stackId ?? ''}>
      <style>{PULSE_CSS}</style>
      <button
        type="button"
        onClick={() => setMinimised(true)}
        aria-expanded={true}
        style={{
          display: 'block',
          width: '100%',
          height: 44,
          padding: '0 12px',
          border: 0,
          borderBottom: '2px solid #000',
          background: '#fff',
          textAlign: 'left',
          fontFamily: 'var(--font-pixel)',
          fontSize: '0.75rem',
          cursor: 'pointer',
        }}
      >
        ▼ Chat
      </button>

      <div
        role="log"
        aria-live="polite"
        style={{ maxHeight: '30vh', overflowY: 'auto', padding: messages.length > 0 || isLoading ? 12 : 0 }}
      >
        {messages.map((m) => (
          <ChatMessage key={m.id} message={m} />
        ))}
        {isLoading && (
          <div className="chat-pulse" data-testid="chat-loading">
            <ChatMessage
              message={{ id: 'loading', role: 'ai', text: '...', timestamp: 0 }}
            />
          </div>
        )}
        {retryText !== null && !isLoading && (
          <TryAgainButton disabled={!isOnline || countdown !== null} onRetry={() => void send(retryText, false)} />
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, padding: 12, borderTop: '2px solid #000' }}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={disabled}
          aria-label="Message"
          rows={1}
          style={{
            flex: 1,
            minHeight: 44,
            border: '2px solid #000',
            borderRadius: 0,
            padding: '8px 12px',
            fontFamily: 'var(--font-body)',
            fontSize: '1rem',
            resize: 'none',
          }}
        />
        {SpeechRecognitionAPI !== undefined && (
          <MicButton isListening={isListening} disabled={disabled} onClick={toggleVoice} />
        )}
        <button
          type="button"
          className="retro-btn"
          disabled={disabled}
          onClick={handleSend}
          style={{ minHeight: 44 }}
        >
          Send
        </button>
      </div>
    </section>
  )
}
