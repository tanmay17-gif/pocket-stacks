import {
  MAX_PHOTO_BYTES,
  MAX_SIDE_PX,
  MAX_SOURCE_BYTES,
  MIN_SIDE_PX,
  type PhotoMimeType,
} from './constants'
import { MAGIC_PREFIX_LENGTH, matchesMagicBytes } from './magicBytes'

export type PhotoPipelineError = 'not_an_image' | 'too_large_source' | 'could_not_fit'

export type PhotoPipelineResult =
  | { ok: true; blob: Blob; width: number; height: number; mimeType: PhotoMimeType }
  | { ok: false; error: PhotoPipelineError }

export const QUALITY_STEPS = [0.8, 0.6, 0.4, 0.2] as const

type CanvasLike = OffscreenCanvas | HTMLCanvasElement

function makeCanvas(width: number, height: number): CanvasLike {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

async function canvasToBlob(canvas: CanvasLike, type: string, quality: number): Promise<Blob | null> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

let webpSupport: Promise<boolean> | undefined

/** One-time check whether the browser can encode WebP; the result is cached. */
export function canEncodeWebp(): Promise<boolean> {
  webpSupport ??= (async () => {
    try {
      const blob = await canvasToBlob(makeCanvas(1, 1), 'image/webp', 0.8)
      return blob !== null && blob.type === 'image/webp'
    } catch {
      return false
    }
  })()
  return webpSupport
}

/** Fits (w, h) so the longer side is at most `maxSide`, keeping aspect ratio and never enlarging. */
export function fitDimensions(w: number, h: number, maxSide: number): { width: number; height: number } {
  const longer = Math.max(w, h)
  if (longer <= maxSide) return { width: w, height: h }
  const scale = maxSide / longer
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  }
}

async function blobMatchesType(blob: Blob, mimeType: PhotoMimeType): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, MAGIC_PREFIX_LENGTH).arrayBuffer())
  return matchesMagicBytes(head, mimeType)
}

/**
 * Decodes, orients, scales and re-encodes a picture to at most MAX_PHOTO_BYTES.
 * Runs entirely on the device. Re-encoding from a canvas drops all metadata.
 */
export async function processPicture(
  file: File,
  canSupportWebp: () => Promise<boolean> = canEncodeWebp,
): Promise<PhotoPipelineResult> {
  if (file.size > MAX_SOURCE_BYTES) return { ok: false, error: 'too_large_source' }

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return { ok: false, error: 'not_an_image' }
  }

  try {
    const mimeType: PhotoMimeType = (await canSupportWebp()) ? 'image/webp' : 'image/jpeg'
    let { width, height } = fitDimensions(bitmap.width, bitmap.height, MAX_SIDE_PX)

    for (;;) {
      const canvas = makeCanvas(width, height)
      const ctx = canvas.getContext('2d') as
        | CanvasRenderingContext2D
        | OffscreenCanvasRenderingContext2D
        | null
      if (!ctx) return { ok: false, error: 'not_an_image' }
      if (mimeType === 'image/jpeg') {
        ctx.fillStyle = '#fff' // JPEG has no alpha
        ctx.fillRect(0, 0, width, height)
      }
      ctx.drawImage(bitmap, 0, 0, width, height)

      for (const quality of QUALITY_STEPS) {
        const blob = await canvasToBlob(canvas, mimeType, quality)
        if (blob && blob.size <= MAX_PHOTO_BYTES && (await blobMatchesType(blob, mimeType))) {
          return { ok: true, blob, width, height, mimeType }
        }
      }

      const longer = Math.max(width, height)
      if (longer <= MIN_SIDE_PX) return { ok: false, error: 'could_not_fit' }
      const next = fitDimensions(width, height, Math.max(MIN_SIDE_PX, Math.floor(longer / 2)))
      width = next.width
      height = next.height
    }
  } finally {
    bitmap.close()
  }
}
