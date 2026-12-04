import { useCallback, useEffect, useRef, useState } from 'react'
import { dither } from './dither'
import { animateValue } from './developLoop'

/** Photos that already ran the Develop_Effect in this page session (REQ-5.4). */
const developed = new Set<string>()

/** Longest canvas side. Keeps the pixel read and dither cheap on a phone. */
const MAX_SIDE = 480
/** Develop fade, at most 900 ms (REQ-5.4). */
const DEVELOP_MS = 800
/** Classic toggle fade. */
const TOGGLE_MS = 300

function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export interface DevelopImageProps {
  /** Key for the once-per-photo rule. Falls back to `src`. */
  photoId?: string
  src: string
  alt: string
  width?: number
  height?: number
  className?: string
  loading?: 'lazy' | 'eager'
  /** Classic_Hold: keep the photo dithered, with a toggle. */
  hold?: boolean
  /** Overrides the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean
  /** Called when the photo cannot load even without crossOrigin. */
  onError?: () => void
}

export function DevelopImage({
  photoId,
  src,
  alt,
  width,
  height,
  className,
  loading,
  hold = false,
  reducedMotion,
  onError,
}: DevelopImageProps) {
  const key = photoId ?? src
  const reduced = reducedMotion ?? prefersReducedMotion()
  const [crossOrigin, setCrossOrigin] = useState<'anonymous' | undefined>('anonymous')
  const [plain, setPlain] = useState(false)
  const [dithered, setDithered] = useState(false)
  const [colour, setColour] = useState(false)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const opacityRef = useRef(1)
  const cancelRef = useRef<(() => void) | undefined>(undefined)

  // A new address starts over.
  const [seenSrc, setSeenSrc] = useState(src)
  if (seenSrc !== src) {
    setSeenSrc(src)
    setCrossOrigin('anonymous')
    setPlain(false)
    setDithered(false)
    setColour(false)
  }

  useEffect(() => () => cancelRef.current?.(), [])

  const handleError = useCallback(() => {
    if (crossOrigin !== undefined) {
      // Reload once without crossOrigin and show the photo plain (REQ-5.8).
      setCrossOrigin(undefined)
      setPlain(true)
      setDithered(false)
      return
    }
    onError?.()
  }, [crossOrigin, onError])

  const handleLoad = useCallback(() => {
    const img = imgRef.current
    // No crossOrigin means a tainted canvas: show the photo plain.
    if (!img || crossOrigin === undefined || plain) return
    // Already developed, or Reduced_Motion outside Classic_Hold: colour at once (REQ-5.4, 5.11).
    if (!hold && (developed.has(key) || reduced)) {
      developed.add(key)
      return
    }
    try {
      const nw = img.naturalWidth
      const nh = img.naturalHeight
      if (!nw || !nh) throw new Error('no size')
      const scale = Math.min(1, MAX_SIDE / Math.max(nw, nh))
      const w = Math.max(1, Math.round(nw * scale))
      const h = Math.max(1, Math.round(nh * scale))
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) throw new Error('no canvas')
      canvas.width = w
      canvas.height = h
      ctx.drawImage(img, 0, 0, w, h)
      const pixels = ctx.getImageData(0, 0, w, h)
      const out = dither(pixels.data, w, h)
      ctx.putImageData(new ImageData(new Uint8ClampedArray(out), w, h), 0, 0)
      opacityRef.current = 1
      canvas.style.opacity = '1'
      setDithered(true)
    } catch {
      setPlain(true)
      setDithered(false)
    }
  }, [crossOrigin, plain, hold, reduced, key])

  // Drive the canvas opacity: 1 shows the 1-bit stage, 0 shows the colour photo.
  const target = hold && !colour ? 1 : 0
  useEffect(() => {
    const canvas = canvasRef.current
    if (!dithered || !canvas) return
    cancelRef.current?.()
    const finish = () => {
      opacityRef.current = target
      canvas.style.opacity = String(target)
      if (!hold) developed.add(key)
    }
    if (opacityRef.current === target || reduced) {
      finish()
      return
    }
    cancelRef.current = animateValue(
      opacityRef.current,
      target,
      hold ? TOGGLE_MS : DEVELOP_MS,
      (v) => {
        opacityRef.current = v
        canvas.style.opacity = String(v)
      },
      finish,
    )
    return () => cancelRef.current?.()
  }, [dithered, target, hold, reduced, key])

  const showCanvas = !plain && crossOrigin !== undefined
  return (
    <span className="ps-develop">
      <img
        ref={imgRef}
        className={className}
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        crossOrigin={crossOrigin}
        onLoad={handleLoad}
        onError={handleError}
      />
      {showCanvas && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={className ? `${className} ps-develop__canvas` : 'ps-develop__canvas'}
          data-ready={dithered ? 'true' : 'false'}
        />
      )}
      {hold && dithered && (
        <button type="button" aria-pressed={colour} className="ps-develop__toggle" onClick={() => setColour((c) => !c)}>
          {colour ? 'Show 1-bit' : 'Show colour'}
        </button>
      )}
    </span>
  )
}
