import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_PHOTO_BYTES, MAX_SIDE_PX, MAX_SOURCE_BYTES } from './constants'
import { matchesMagicBytes } from './magicBytes'
import { processPicture } from './pipeline'

const RUNS = { numRuns: 100 }

// --- Fake browser APIs (the test environment is Node, without a DOM) ---------------------------

let bitmapDims = { width: 100, height: 100 }
let bytesPerPixelAtFullQuality = 0.1
const bitmapCalls: unknown[][] = []
const canvasesCreated: Array<{ width: number; height: number }> = []

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0]
const WEBP_HEAD = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]

class FakeOffscreenCanvas {
  width: number
  height: number
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    canvasesCreated.push({ width, height })
  }
  getContext() {
    return { fillStyle: '', fillRect() {}, drawImage() {} }
  }
  async convertToBlob({ type, quality }: { type: string; quality: number }) {
    const head = type === 'image/webp' ? WEBP_HEAD : JPEG_HEAD
    const size = Math.max(head.length, Math.ceil(this.width * this.height * quality * bytesPerPixelAtFullQuality))
    const bytes = new Uint8Array(size)
    bytes.set(head)
    return new Blob([bytes], { type })
  }
}

function fakeFile(bytes: Uint8Array | number[], type = 'image/jpeg'): File {
  return new File([new Uint8Array(bytes)], 'pic', { type })
}

function oversizedFile(size: number): File {
  const f = fakeFile(JPEG_HEAD)
  Object.defineProperty(f, 'size', { value: size })
  return f
}

beforeEach(() => {
  bitmapCalls.length = 0
  canvasesCreated.length = 0
  bitmapDims = { width: 100, height: 100 }
  bytesPerPixelAtFullQuality = 0.1
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
  vi.stubGlobal('createImageBitmap', async (file: File, opts?: unknown) => {
    bitmapCalls.push([file, opts])
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    const isJpeg = head[0] === 0xff && head[1] === 0xd8
    const isWebp = head[0] === 0x52 && head[8] === 0x57
    if (!isJpeg && !isWebp) throw new Error('undecodable')
    return { ...bitmapDims, close() {} }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// --- Property 9 ---------------------------------------------------------------------------------

describe('Feature: landing-themes-photos, Property 9: Photo pipeline output invariant', () => {
  it('any successful output is within size/dimension limits, matches its MIME type, and keeps aspect ratio', async () => {
    // **Validates: Requirements 9.4, 9.7, 9.8, 9.9, 9.10**
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 6000 }),
        fc.integer({ min: 1, max: 6000 }),
        fc.double({ min: 0.001, max: 3, noNaN: true }),
        fc.boolean(),
        async (w, h, density, webp) => {
          bitmapDims = { width: w, height: h }
          bytesPerPixelAtFullQuality = density
          const result = await processPicture(fakeFile(JPEG_HEAD), async () => webp)
          if (!result.ok) {
            expect(result.error).toBe('could_not_fit')
            return
          }
          expect(result.blob.size).toBeLessThanOrEqual(MAX_PHOTO_BYTES)
          expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(MAX_SIDE_PX)
          expect(result.width).toBeLessThanOrEqual(w)
          expect(result.height).toBeLessThanOrEqual(h)
          expect(result.mimeType).toBe(webp ? 'image/webp' : 'image/jpeg')
          expect(result.blob.type).toBe(result.mimeType)
          const head = new Uint8Array(await result.blob.slice(0, 12).arrayBuffer())
          expect(matchesMagicBytes(head, result.mimeType)).toBe(true)
          // Aspect ratio is kept (within rounding of the shorter side).
          const s = Math.max(result.width, result.height) / Math.max(w, h)
          expect(Math.abs(result.width - w * s)).toBeLessThanOrEqual(1.5)
          expect(Math.abs(result.height - h * s)).toBeLessThanOrEqual(1.5)
        },
      ),
      RUNS,
    )
  })
})

// --- Property 10 --------------------------------------------------------------------------------

describe('Feature: landing-themes-photos, Property 10: Photo pipeline rejects invalid or oversized sources before decoding', () => {
  it('rejects sources over 15 MB with too_large_source without decoding', async () => {
    // **Validates: Requirements 9.11, 9.17**
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: MAX_SOURCE_BYTES + 1, max: MAX_SOURCE_BYTES * 20 }),
        async (size) => {
          bitmapCalls.length = 0
          const result = await processPicture(oversizedFile(size))
          expect(result).toEqual({ ok: false, error: 'too_large_source' })
          expect(bitmapCalls).toHaveLength(0)
        },
      ),
      RUNS,
    )
  })

  it('rejects non-image bytes with not_an_image and produces no output', async () => {
    // **Validates: Requirements 9.11, 9.17**
    await fc.assert(
      fc.asyncProperty(
        fc
          .uint8Array({ minLength: 0, maxLength: 64 })
          .filter((b) => !(b[0] === 0xff && b[1] === 0xd8) && !(b[0] === 0x52 && b[8] === 0x57)),
        async (bytes) => {
          canvasesCreated.length = 0
          const result = await processPicture(fakeFile(bytes, 'image/png'))
          expect(result).toEqual({ ok: false, error: 'not_an_image' })
          expect(canvasesCreated).toHaveLength(0)
        },
      ),
      RUNS,
    )
  })
})

// --- Unit tests ---------------------------------------------------------------------------------

describe('photo pipeline unit tests', () => {
  it('falls back to JPEG when WebP encoding is unsupported', async () => {
    // **Validates: Requirements 9.9**
    const result = await processPicture(fakeFile(JPEG_HEAD), async () => false)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.mimeType).toBe('image/jpeg')
    expect(result.blob.type).toBe('image/jpeg')
    const head = new Uint8Array(await result.blob.slice(0, 3).arrayBuffer())
    expect(Array.from(head)).toEqual([0xff, 0xd8, 0xff])
  })

  it('uses WebP when supported', async () => {
    const result = await processPicture(fakeFile(JPEG_HEAD), async () => true)
    expect(result.ok && result.mimeType).toBe('image/webp')
  })

  it('decodes with from-image orientation and keeps the oriented (portrait) shape', async () => {
    // **Validates: Requirements 9.4**
    bitmapDims = { width: 1200, height: 3000 } // as reported after EXIF rotation
    const result = await processPicture(fakeFile(JPEG_HEAD), async () => true)
    expect(bitmapCalls[0][1]).toEqual({ imageOrientation: 'from-image' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.height).toBe(MAX_SIDE_PX)
    expect(result.width).toBe(240)
  })

  it('accepts a source of exactly 15 MB', async () => {
    // **Validates: Requirements 9.11**
    const bytes = new Uint8Array(MAX_SOURCE_BYTES)
    bytes.set(JPEG_HEAD)
    const file = fakeFile(bytes)
    expect(file.size).toBe(MAX_SOURCE_BYTES)
    const result = await processPicture(file, async () => true)
    expect(result.ok).toBe(true)
    expect(bitmapCalls).toHaveLength(1)
  })

  it('rejects a source one byte over 15 MB', async () => {
    const result = await processPicture(oversizedFile(MAX_SOURCE_BYTES + 1))
    expect(result).toEqual({ ok: false, error: 'too_large_source' })
  })

  it('returns could_not_fit when nothing fits even at the minimum size', async () => {
    bitmapDims = { width: 160, height: 160 }
    bytesPerPixelAtFullQuality = 20
    const result = await processPicture(fakeFile(JPEG_HEAD), async () => true)
    expect(result).toEqual({ ok: false, error: 'could_not_fit' })
  })
})
