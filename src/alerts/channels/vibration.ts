// Vibration channel (Requirements 10.7, 10.8): one pulse of at most 400 ms.
export const VIBRATION_MS = 300

export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

export function vibrateOnce(): boolean {
  if (!isVibrationSupported()) return false
  try {
    return navigator.vibrate(VIBRATION_MS)
  } catch {
    return false
  }
}
