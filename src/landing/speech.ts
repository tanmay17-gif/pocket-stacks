/** Web Speech API wrapper with feature detection (REQ-1.4, 1.5). */

export interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike

type SpeechHost = { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }

/** The browser's speech recognition constructor, or undefined when it has none. Read at call time. */
export function getSpeechRecognition(host?: unknown): SpeechRecognitionCtor | undefined {
  const w = host ?? (typeof window === 'undefined' ? undefined : window)
  if (typeof w !== 'object' || w === null) return undefined
  const h = w as SpeechHost
  const ctor = h.SpeechRecognition ?? h.webkitSpeechRecognition
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionCtor) : undefined
}

export interface Dictation {
  stop: () => void
}

/** Starts one dictation. Calls onText with the spoken words and onEnd when listening stops. Returns undefined if start fails. */
export function startDictation(
  Ctor: SpeechRecognitionCtor,
  onText: (text: string) => void,
  onEnd: () => void,
): Dictation | undefined {
  try {
    const rec = new Ctor()
    rec.continuous = false
    rec.interimResults = false
    rec.onresult = (e) => {
      const text = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ')
        .trim()
      if (text !== '') onText(text)
    }
    rec.onend = onEnd
    rec.onerror = onEnd
    rec.start()
    return { stop: () => rec.stop() }
  } catch {
    return undefined
  }
}
