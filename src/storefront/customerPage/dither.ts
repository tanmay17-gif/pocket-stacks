/**
 * Dither_Function: pure Bayer 8x8 ordered dither to 1-bit black and white.
 * Output has the same length as the input; every pixel is 0,0,0,255 or 255,255,255,255.
 */

/** 8x8 Bayer index matrix, values 0..63. */
const BAYER_8X8: readonly number[] = (() => {
  let m: number[][] = [[0, 2], [3, 1]]
  while (m.length < 8) {
    const n = m.length
    const next: number[][] = Array.from({ length: n * 2 }, () => new Array<number>(n * 2).fill(0))
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = m[y][x] * 4
        next[y][x] = v
        next[y][x + n] = v + 2
        next[y + n][x] = v + 3
        next[y + n][x + n] = v + 1
      }
    }
    m = next
  }
  return m.flat()
})()

export function dither(rgba: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const a = (rgba[i + 3] ?? 255) / 255
      // Composite over white so transparent pixels become white.
      const r = (rgba[i] ?? 0) * a + 255 * (1 - a)
      const g = (rgba[i + 1] ?? 0) * a + 255 * (1 - a)
      const b = (rgba[i + 2] ?? 0) * a + 255 * (1 - a)
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
      const threshold = ((BAYER_8X8[(y & 7) * 8 + (x & 7)] + 0.5) / 64) * 255
      const v = lum > threshold ? 255 : 0
      out[i] = v
      out[i + 1] = v
      out[i + 2] = v
      out[i + 3] = 255
    }
  }
  return out
}
