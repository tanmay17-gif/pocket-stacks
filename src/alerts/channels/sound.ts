// Sound channel (Requirements 10.5, 10.6). Plays the one bundled sound, at most once per 2 s.
// The file is fetched from the app's own origin and decoded with Web Audio, so it needs no
// `media-src` in the Content Security Policy and no outside host.
export const SOUND_MIN_GAP_MS = 2_000
export const SOUND_URL = `${import.meta.env.BASE_URL}sounds/order-chime.wav`

let lastPlayedAt = Number.NEGATIVE_INFINITY
let ctx: AudioContext | undefined
let buffer: Promise<AudioBuffer | undefined> | undefined

/** Pure: true when at least 2 s passed since the last sound. */
export function soundAllowed(lastAt: number, now: number): boolean {
  return now - lastAt >= SOUND_MIN_GAP_MS
}

function audioContext(): AudioContext | undefined {
  if (ctx) return ctx
  const Ctor: typeof AudioContext | undefined = typeof AudioContext !== 'undefined' ? AudioContext : undefined
  if (!Ctor) return undefined
  ctx = new Ctor()
  return ctx
}

/**
 * Plays the order sound. A preview (`force`) skips the 2 s gap, because the owner just tapped.
 * Call it inside the tap handler for a preview: that unlocks audio in the browser. Never throws.
 */
export function playOrderChime(options: { force?: boolean; now?: number } = {}): boolean {
  const now = options.now ?? Date.now()
  if (!options.force && !soundAllowed(lastPlayedAt, now)) return false
  try {
    const c = audioContext()
    if (!c) return false
    lastPlayedAt = now
    void c.resume().catch(() => undefined)
    buffer ??= fetch(SOUND_URL)
      .then((r) => r.arrayBuffer())
      .then((data) => c.decodeAudioData(data))
      .catch(() => undefined)
    void buffer.then((b) => {
      if (!b) return
      const src = c.createBufferSource()
      src.buffer = b
      src.connect(c.destination)
      src.start()
    })
    return true
  } catch {
    return false
  }
}

/** Test helper. */
export function resetSoundForTests(): void {
  lastPlayedAt = Number.NEGATIVE_INFINITY
  ctx = undefined
  buffer = undefined
}
