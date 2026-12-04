import { useMemo } from 'react'
import { drawnPattern, DEFAULT_PATTERN_SIZE } from './drawnPattern'

export interface DrawnPatternProps {
  /** Text the pattern is drawn from: a shop name or a product name. */
  readonly seed: string
  /** Cells per side. Defaults to 56. */
  readonly size?: number
  readonly className?: string
}

/**
 * Decorative 1-bit art. Ink cells use `currentColor` on a transparent
 * background; the knockout around the initial is simply absent ink, so any
 * theme paper shows through. Cells are merged into one path of per-row runs.
 * Hidden from assistive technology: the name is always shown as text elsewhere.
 */
export function DrawnPattern({ seed, size = DEFAULT_PATTERN_SIZE, className }: DrawnPatternProps) {
  const spec = useMemo(() => drawnPattern(seed, size), [seed, size])
  const d = useMemo(() => {
    const parts: string[] = []
    const cells = spec.cells
    let i = 0
    while (i < cells.length) {
      const start = cells[i]!
      let len = 1
      while (i + len < cells.length) {
        const c = cells[i + len]!
        if (c.y !== start.y || c.x !== start.x + len) break
        len++
      }
      parts.push(`M${start.x} ${start.y}h${len}v1h-${len}z`)
      i += len
    }
    return parts.join('')
  }, [spec])
  return (
    <svg
      className={className}
      viewBox={`0 0 ${spec.size} ${spec.size}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      shapeRendering="crispEdges"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      data-pattern={spec.kind}
    >
      <path d={d} />
    </svg>
  )
}

export default DrawnPattern
