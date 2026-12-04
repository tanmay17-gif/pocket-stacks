/**
 * Drawn_Pattern: fine 1-bit art seeded from a text. A Bayer-dithered gradient
 * (direction, offset and period come from the seed) with a large pixel initial
 * (first letter or digit of the text) on top, surrounded by a knockout outline
 * with no ink. The same seed and size always give the same spec.
 * Pure: no Math.random, no Date, no DOM.
 */

export type PatternKind = 'dither'

export interface PatternSpec {
  readonly kind: PatternKind
  /** Cells per side. The pattern is a square grid of size x size cells. */
  readonly size: number
  /** Gradient direction in degrees (one of 12 steps of 30 degrees). */
  readonly angle: number
  /** The uppercase character drawn as the large initial. */
  readonly initial: string
  /** Ink cells, in row-major order, as integer grid coordinates. */
  readonly cells: readonly { readonly x: number; readonly y: number }[]
}

export const MIN_PATTERN_SIZE = 16
export const MAX_PATTERN_SIZE = 64
export const DEFAULT_PATTERN_SIZE = 56

const ANGLES: readonly number[] = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]

/** 5x7 pixel glyphs. '#' is ink. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
}

/** Used for any character outside A-Z and 0-9. */
const FALLBACK_GLYPH: readonly string[] = [
  '.###.',
  '#...#',
  '....#',
  '...#.',
  '..#..',
  '.....',
  '..#..',
]
export const FALLBACK_INITIAL = '?'

const GLYPH_W = 5
const GLYPH_H = 7

/** FNV-1a 32-bit hash of the text, by UTF-16 code unit. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32: small seeded generator returning floats in [0, 1). */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 8x8 Bayer matrix with values 0..63, built by the standard recursion. */
const BAYER: readonly number[] = (() => {
  let m: number[][] = [[0]]
  while (m.length < 8) {
    const n = m.length
    const next: number[][] = Array.from({ length: n * 2 }, () => new Array<number>(n * 2).fill(0))
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = (m[y] as number[])[x] as number
        ;(next[y] as number[])[x] = 4 * v
        ;(next[y] as number[])[x + n] = 4 * v + 2
        ;(next[y + n] as number[])[x] = 4 * v + 3
        ;(next[y + n] as number[])[x + n] = 4 * v + 1
      }
    }
    m = next
  }
  return m.flat()
})()

function clampSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_PATTERN_SIZE
  return Math.min(MAX_PATTERN_SIZE, Math.max(MIN_PATTERN_SIZE, Math.round(size)))
}

/** The first character of the text as an uppercase letter or digit, else the fallback. */
export function initialOf(seed: string): string {
  const first = Array.from(seed.trim())[0]
  if (first === undefined) return FALLBACK_INITIAL
  const up = first.toUpperCase()
  return Object.prototype.hasOwnProperty.call(GLYPHS, up) ? up : FALLBACK_INITIAL
}

export function drawnPattern(seed: string, size: number = DEFAULT_PATTERN_SIZE): PatternSpec {
  const n = clampSize(size)
  const rand = rng(hash(seed))
  const angle = ANGLES[Math.floor(rand() * ANGLES.length)] as number
  const offset = rand()
  const waves = 1 + Math.floor(rand() * 2) // 1 or 2 light-to-dark sweeps
  const initial = initialOf(seed)

  // Gradient value in [0, 1] per cell, from a projection onto the direction.
  const rad = (angle * Math.PI) / 180
  const dx = Math.cos(rad)
  const dy = Math.sin(rad)
  const span = Math.abs(dx) + Math.abs(dy)
  const gradient = (x: number, y: number): number => {
    const px = (x + 0.5) / n - 0.5
    const py = (y + 0.5) / n - 0.5
    const proj = (px * dx + py * dy) / span + 0.5 // 0..1
    const f = (((proj * waves + offset) % 1) + 1) % 1
    return 1 - Math.abs(2 * f - 1) // triangle wave, smooth at the wrap
  }

  // Glyph mask scaled up and centred, then grown by one cell for the knockout.
  const scale = Math.max(1, Math.floor((n * 0.7) / GLYPH_H))
  const gw = GLYPH_W * scale
  const gh = GLYPH_H * scale
  const ox = Math.floor((n - gw) / 2)
  const oy = Math.floor((n - gh) / 2)
  const glyph = GLYPHS[initial] ?? FALLBACK_GLYPH
  const inGlyph = (x: number, y: number): boolean => {
    const gx = Math.floor((x - ox) / scale)
    const gy = Math.floor((y - oy) / scale)
    if (x < ox || y < oy || gx >= GLYPH_W || gy >= GLYPH_H) return false
    return glyph[gy]?.[gx] === '#'
  }
  const inKnockout = (x: number, y: number): boolean => {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (inGlyph(x + i, y + j)) return true
    return false
  }

  const cells: { x: number; y: number }[] = []
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (inGlyph(x, y)) {
        cells.push({ x, y })
      } else if (!inKnockout(x, y)) {
        const threshold = ((BAYER[(y % 8) * 8 + (x % 8)] as number) + 0.5) / 64
        if (gradient(x, y) > threshold) cells.push({ x, y })
      }
    }
  }
  return { kind: 'dither', size: n, angle, initial, cells }
}
