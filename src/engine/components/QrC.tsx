import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

// Minimal pure-JS QR encoder: byte mode, error correction L, versions 1-10,
// fixed mask 0. Returns null when the text does not fit.

const ECC_PER_BLOCK = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18]
const NUM_BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4]

function rawModules(ver: number): number {
  let r = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2
    r -= (25 * n - 10) * n - 55
    if (ver >= 7) r -= 36
  }
  return r
}

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function rsRemainder(data: number[], degree: number): number[] {
  const coef: number[] = new Array<number>(degree).fill(0)
  coef[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      coef[j] = gfMul(coef[j], root)
      if (j + 1 < degree) coef[j] ^= coef[j + 1]
    }
    root = gfMul(root, 2)
  }
  const result: number[] = new Array<number>(degree).fill(0)
  for (const b of data) {
    const factor = b ^ (result.shift() ?? 0)
    result.push(0)
    for (let i = 0; i < degree; i++) result[i] ^= gfMul(coef[i], factor)
  }
  return result
}

function alignPositions(ver: number): number[] {
  if (ver === 1) return []
  const n = Math.floor(ver / 7) + 2
  const size = ver * 4 + 17
  const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2
  const res = [6]
  for (let pos = size - 7; res.length < n; pos -= step) res.splice(1, 0, pos)
  return res
}

export function encodeQr(text: string): boolean[][] | null {
  const bytes = Array.from(new TextEncoder().encode(text))
  let ver = 0
  for (let v = 1; v <= 10; v++) {
    const capBits = (Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[v - 1] * NUM_BLOCKS[v - 1]) * 8
    if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= capBits) {
      ver = v
      break
    }
  }
  if (ver === 0) return null

  const eccLen = ECC_PER_BLOCK[ver - 1]
  const numBlocks = NUM_BLOCKS[ver - 1]
  const rawCw = Math.floor(rawModules(ver) / 8)
  const dataCw = rawCw - eccLen * numBlocks

  // Data bits
  const bits: number[] = []
  const put = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }
  put(0b0100, 4)
  put(bytes.length, ver < 10 ? 8 : 16)
  for (const b of bytes) put(b, 8)
  put(0, Math.min(4, dataCw * 8 - bits.length))
  while (bits.length % 8 !== 0) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]
    data.push(b)
  }
  for (let pad = 0xec; data.length < dataCw; pad ^= 0xec ^ 0x11) data.push(pad)

  // Blocks + interleave
  const numShort = numBlocks - (rawCw % numBlocks)
  const shortLen = Math.floor(rawCw / numBlocks)
  const blocks: number[][] = []
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1))
    k += dat.length
    const ecc = rsRemainder(dat, eccLen)
    if (i < numShort) dat.push(0)
    blocks.push(dat.concat(ecc))
  }
  const all: number[] = []
  for (let i = 0; i < blocks[0].length; i++) {
    for (let j = 0; j < blocks.length; j++) {
      if (i !== shortLen - eccLen || j >= numShort) all.push(blocks[j][i])
    }
  }

  // Matrix
  const size = ver * 4 + 17
  const mod: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const fn: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const set = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    mod[y][x] = dark
    fn[y][x] = true
  }

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        set(cx + dx, cy + dy, d !== 2 && d !== 4)
      }
    }
  }
  finder(3, 3)
  finder(size - 4, 3)
  finder(3, size - 4)
  const ap = alignPositions(ver)
  for (let a = 0; a < ap.length; a++) {
    for (let b = 0; b < ap.length; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === ap.length - 1) || (a === ap.length - 1 && b === 0)) continue
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(ap[a] + dx, ap[b] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
        }
      }
    }
  }

  const drawFormat = (mask: number) => {
    const d = (1 << 3) | mask // ECC level L = 01
    let rem = d
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const f = ((d << 10) | rem) ^ 0x5412
    const bit = (i: number) => ((f >>> i) & 1) !== 0
    for (let i = 0; i <= 5; i++) set(8, i, bit(i))
    set(8, 7, bit(6))
    set(8, 8, bit(7))
    set(7, 8, bit(8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i))
    set(8, size - 8, true)
  }
  drawFormat(0)

  if (ver >= 7) {
    let rem = ver
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const v = (ver << 12) | rem
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) !== 0
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      set(a, b, dark)
      set(b, a, dark)
    }
  }

  // Codewords (zigzag)
  let idx = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (!fn[y][x] && idx < all.length * 8) {
          mod[y][x] = ((all[idx >>> 3] >>> (7 - (idx & 7))) & 1) !== 0
          idx++
        }
      }
    }
  }

  // Mask 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!fn[y][x] && (x + y) % 2 === 0) mod[y][x] = !mod[y][x]
    }
  }
  return mod
}

export function QrC({ component }: ComponentProps<Extract<Component, { type: 'qr' }>>) {
  let matrix: boolean[][] | null = null
  try {
    matrix = component.value ? encodeQr(component.value) : null
  } catch {
    matrix = null
  }
  if (!matrix) {
    return <div style={{ minHeight: 44, border: '2px solid #000', padding: 8 }}>QR unavailable</div>
  }
  const quiet = 4
  const n = matrix.length + quiet * 2
  return (
    <svg
      viewBox={`0 0 ${n} ${n}`}
      role="img"
      aria-label="QR code"
      shapeRendering="crispEdges"
      style={{ width: 200, maxWidth: '100%', background: '#fff' }}
    >
      <rect width={n} height={n} fill="#fff" />
      {matrix.flatMap((row, y) =>
        row.map((dark, x) =>
          dark ? <rect key={`${x}-${y}`} x={x + quiet} y={y + quiet} width={1} height={1} fill="#000" /> : null,
        ),
      )}
    </svg>
  )
}
