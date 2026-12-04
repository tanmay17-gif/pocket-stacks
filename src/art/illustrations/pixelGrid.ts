/**
 * A tiny 1-bit raster used to author the landing illustrations in code (living-stack 9.2).
 * Shapes are painted onto a grid of cells with an ordered (Bayer 4x4) dither, then the grid is turned
 * into ONE merged SVG path: one `h v h z` segment per horizontal run of ink, never one element per cell.
 * Deterministic: the same drawing always gives the same path. No colours: ink cells are `currentColor`.
 */

/** Bayer 4x4 thresholds 0..15. A cell is ink when its threshold is below the level. */
const BAYER4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
]

/** Fill levels, 0 (paper) to 16 (solid ink). Mid levels are ordered-dither shades. */
export const PAPER = 0
export const L12 = 2
export const L25 = 4
export const L50 = 8
export const L75 = 12
export const INK = 16

export type Point = readonly [number, number]

function isOn(x: number, y: number, level: number): boolean {
  if (level >= INK) return true
  if (level <= PAPER) return false
  return (BAYER4[y & 3]?.[x & 3] ?? 0) < level
}

export class Grid {
  readonly cells: Uint8Array
  readonly w: number
  readonly h: number

  constructor(w: number, h: number) {
    this.w = w
    this.h = h
    this.cells = new Uint8Array(w * h)
  }

  /** Paint one cell. `over` only adds ink and never erases what is under it. */
  put(x: number, y: number, level: number, over = false): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const on = isOn(x, y, level)
    const i = y * this.w + x
    if (on) this.cells[i] = 1
    else if (!over) this.cells[i] = 0
  }

  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : (this.cells[y * this.w + x] ?? 0)
  }

  rect(x: number, y: number, w: number, h: number, level: number = INK, over = false): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, level, over)
  }

  /** One-cell outline. */
  frame(x: number, y: number, w: number, h: number, level: number = INK): void {
    this.rect(x, y, w, 1, level)
    this.rect(x, y + h - 1, w, 1, level)
    this.rect(x, y, 1, h, level)
    this.rect(x + w - 1, y, 1, h, level)
  }

  /** A rectangle with its four corner cells cut off. */
  roundRect(x: number, y: number, w: number, h: number, level: number = INK): void {
    this.rect(x, y, w, h, level)
    this.put(x, y, PAPER)
    this.put(x + w - 1, y, PAPER)
    this.put(x, y + h - 1, PAPER)
    this.put(x + w - 1, y + h - 1, PAPER)
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, level: number = INK, over = false): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx
        const dy = (y + 0.5 - cy) / ry
        if (dx * dx + dy * dy <= 1) this.put(x, y, level, over)
      }
    }
  }

  disc(cx: number, cy: number, r: number, level: number = INK, over = false): void {
    this.ellipse(cx, cy, r, r, level, over)
  }

  /** Even-odd polygon fill sampled at cell centres. */
  poly(points: readonly Point[], level: number = INK, over = false): void {
    if (points.length < 3) return
    const ys = points.map((p) => p[1])
    const xs = points.map((p) => p[0])
    const y0 = Math.floor(Math.min(...ys))
    const y1 = Math.ceil(Math.max(...ys))
    const x0 = Math.floor(Math.min(...xs))
    const x1 = Math.ceil(Math.max(...xs))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (inside(points, x + 0.5, y + 0.5)) this.put(x, y, level, over)
      }
    }
  }

  /** Bresenham line, one cell thick. */
  line(x0: number, y0: number, x1: number, y1: number, level: number = INK): void {
    let x = Math.round(x0)
    let y = Math.round(y0)
    const ex = Math.round(x1)
    const ey = Math.round(y1)
    const dx = Math.abs(ex - x)
    const dy = -Math.abs(ey - y)
    const sx = x < ex ? 1 : -1
    const sy = y < ey ? 1 : -1
    let err = dx + dy
    for (let n = 0; n < 4096; n++) {
      this.put(x, y, level)
      if (x === ex && y === ey) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x += sx
      }
      if (e2 <= dx) {
        err += dx
        y += sy
      }
    }
  }

  /** A filled polygon with an ink outline. */
  polyFrame(points: readonly Point[], fill: number = PAPER): void {
    this.poly(points, fill)
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!
      const b = points[(i + 1) % points.length]!
      this.line(a[0], a[1], b[0], b[1])
    }
  }

  /** Text in the 3x5 pixel font below. Unknown characters are skipped. */
  text(x: number, y: number, s: string, level: number = INK): void {
    let cx = x
    for (const ch of s) {
      const glyph = FONT[ch]
      if (glyph) {
        for (let i = 0; i < 15; i++) if (glyph[i] === '1') this.put(cx + (i % 3), y + Math.floor(i / 3), level)
      }
      cx += 4
    }
  }

  /** Number of ink cells. */
  inkCount(): number {
    let n = 0
    for (const c of this.cells) n += c
    return n
  }

  /** One merged path: a `h v h z` segment per horizontal run, joined with relative moves. */
  toPath(): string {
    let d = ''
    let penX = 0
    let penY = 0
    let started = false
    for (let y = 0; y < this.h; y++) {
      let x = 0
      while (x < this.w) {
        if (this.cells[y * this.w + x] !== 1) {
          x++
          continue
        }
        const start = x
        while (x < this.w && this.cells[y * this.w + x] === 1) x++
        const run = x - start
        d += started ? `m${start - penX} ${y - penY}` : `M${start} ${y}`
        d += `h${run}v1h-${run}z`
        penX = start
        penY = y
        started = true
      }
    }
    return d
  }
}

function inside(points: readonly Point[], px: number, py: number): boolean {
  let hit = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!
    const [xj, yj] = points[j]!
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/** Rectangle corners rotated about (cx, cy), for fanned cards. Angle in degrees. */
export function rotatedRect(cx: number, cy: number, w: number, h: number, deg: number, pivotY = 0): Point[] {
  const a = (deg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  // Corners relative to the pivot at the bottom centre (pivotY = 0) of the rectangle.
  const corners: Point[] = [
    [-w / 2, -h + pivotY],
    [w / 2, -h + pivotY],
    [w / 2, pivotY],
    [-w / 2, pivotY],
  ]
  return corners.map(([x, y]) => [cx + x * cos - y * sin, cy + x * sin + y * cos] as const)
}

/** 3x5 glyphs, row-major. Only the letters the scenes spell. */
const FONT: Readonly<Record<string, string>> = {
  O: '111101101101111',
  P: '111101111100100',
  E: '111100111100111',
  N: '101111111111101',
}
