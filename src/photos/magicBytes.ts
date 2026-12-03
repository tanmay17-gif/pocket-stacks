import type { PhotoMimeType } from './constants'

/** Bytes needed to decide the type (RIFF header + WEBP tag). */
export const MAGIC_PREFIX_LENGTH = 12

function isJpeg(b: Uint8Array): boolean {
  return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
}

function isWebp(b: Uint8Array): boolean {
  return (
    b.length >= 12 &&
    b[0] === 0x52 && // R
    b[1] === 0x49 && // I
    b[2] === 0x46 && // F
    b[3] === 0x46 && // F
    b[8] === 0x57 && // W
    b[9] === 0x45 && // E
    b[10] === 0x42 && // B
    b[11] === 0x50 // P
  )
}

/** Returns the MIME type the leading bytes identify, or undefined. */
export function sniffMimeType(bytes: Uint8Array): PhotoMimeType | undefined {
  if (isJpeg(bytes)) return 'image/jpeg'
  if (isWebp(bytes)) return 'image/webp'
  return undefined
}

/** True when the bytes carry the magic bytes of the declared MIME type. */
export function matchesMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') return isJpeg(bytes)
  if (mimeType === 'image/webp') return isWebp(bytes)
  return false
}
