import { Grid, INK, L12, L25, L50, L75, PAPER, rotatedRect, type Point } from './pixelGrid'

/** Every scene is a 64x64 grid of cells. Original drawings; no logos, no product names. */
export const SCENE_SIZE = 64

export type SceneId = 'shop' | 'say' | 'cafe' | 'tailor' | 'salon' | 'grocery' | 'computer' | 'phone'

/** Pavement: a ground line, a dithered kerb and slab joints. */
function ground(g: Grid, y = 57): void {
  g.rect(0, y, g.w, 1, INK)
  g.rect(0, y + 1, g.w, g.h - y - 1, L25)
  g.rect(0, y + 1, g.w, 1, L75)
  for (let x = 4; x < g.w; x += 12) g.rect(x, y + 4, 1, g.h - y - 4, L75)
}

/** Striped awning with a scalloped edge and a soft shadow on the wall below. */
function awning(g: Grid, x: number, y: number, w: number, h: number, stripe: number, light = PAPER): void {
  g.rect(x, y - 1, w, 1, INK)
  const n = Math.ceil(w / stripe)
  for (let i = 0; i < n; i++) {
    const sx = x + i * stripe
    const sw = Math.min(stripe, x + w - sx)
    const level = i % 2 === 0 ? INK : light
    g.rect(sx, y, sw, h, level)
    g.rect(sx + 1, y + h, Math.max(sw - 2, 1), 1, level)
    if (sw > 3) g.rect(sx + 2, y + h + 1, sw - 4, 1, level)
    if (level !== INK) {
      g.rect(sx, y + h - 1, sw, 1, INK)
      g.rect(sx, y, 1, h, INK)
    }
  }
  g.rect(x, y + h + 3, w, 2, L50, true)
}

/** Window with a frame, a dithered back wall and a dithered sill. */
function windowPane(g: Grid, x: number, y: number, w: number, h: number, back = L25): void {
  g.rect(x, y, w, h, PAPER)
  g.rect(x + 1, y + 1, w - 2, h - 2, back)
  g.frame(x, y, w, h)
  g.frame(x - 1, y - 1, w + 2, h + 2, L50)
  g.rect(x - 2, y + h, w + 4, 2, INK)
}

/** A door with a frame, a glass panel and a handle. */
function door(g: Grid, x: number, y: number, w: number, h: number): void {
  g.rect(x, y, w, h, PAPER)
  g.frame(x, y, w, h)
  g.frame(x + 1, y + 1, w - 2, h - 2, L50)
  g.rect(x + 3, y + 3, w - 6, Math.floor(h / 2), L75)
  g.frame(x + 3, y + 3, w - 6, Math.floor(h / 2))
  g.rect(x + 4, y + 4, 2, Math.floor(h / 2) - 2, PAPER, false)
  g.rect(x + w - 4, y + Math.floor(h / 2) + 7, 2, 3, INK)
}

function shop(): Grid {
  const g = new Grid(64, 64)
  g.rect(3, 9, 58, 48, L12)
  g.frame(3, 9, 58, 48)
  g.rect(3, 9, 58, 11, INK)
  g.text(24, 12, 'OPEN', PAPER)
  for (const bx of [6, 56]) g.rect(bx, 12, 2, 5, PAPER)
  awning(g, 2, 21, 60, 6, 6)
  // Window onto the counter.
  windowPane(g, 7, 33, 32, 22, L25)
  g.rect(8, 40, 30, 1, INK)
  for (let i = 0; i < 6; i++) {
    g.rect(9 + i * 5, 36, 3, 4, i % 2 === 0 ? INK : L50)
    g.rect(9 + i * 5, 36, 3, 1, INK)
  }
  g.rect(23, 34, 1, 20, INK)
  // Counter, with a cake dome, a bag and a till.
  g.rect(7, 47, 32, 2, INK)
  g.rect(8, 49, 30, 6, L75)
  for (let x = 13; x < 38; x += 6) g.rect(x, 49, 1, 6, PAPER)
  g.ellipse(14, 46, 4, 3, PAPER)
  g.rect(10, 46, 9, 1, INK)
  g.rect(11, 45, 7, 1, INK)
  g.rect(12, 43, 5, 1, INK)
  g.rect(12, 44, 5, 1, L50)
  g.rect(27, 42, 8, 5, INK)
  g.rect(28, 43, 6, 2, PAPER)
  g.rect(26, 41, 3, 1, INK)
  g.rect(21, 43, 4, 4, PAPER)
  g.frame(21, 43, 4, 4)
  // Door, ajar, with light spilling on the step.
  g.rect(44, 31, 13, 26, L75)
  g.frame(44, 31, 13, 26)
  g.polyFrame(
    [
      [44, 31],
      [49, 33],
      [49, 56],
      [44, 57],
    ],
    INK,
  )
  g.rect(46, 44, 1, 3, PAPER)
  g.rect(51, 37, 5, 14, PAPER, true)
  g.poly(
    [
      [50, 57],
      [56, 57],
      [58, 61],
      [48, 61],
    ],
    PAPER,
  )
  ground(g)
  g.poly(
    [
      [50, 57],
      [56, 57],
      [58, 61],
      [48, 61],
    ],
    L12,
  )
  return g
}

function say(): Grid {
  const g = new Grid(64, 64)
  // Speech bubble.
  g.roundRect(3, 3, 40, 23, INK)
  g.roundRect(5, 5, 36, 19, PAPER)
  g.poly(
    [
      [10, 24],
      [22, 24],
      [11, 32],
    ],
    INK,
  )
  g.poly(
    [
      [12, 22],
      [19, 22],
      [12, 28],
    ],
    PAPER,
  )
  // Voice bars inside the bubble.
  const bars = [3, 6, 9, 5, 8, 4, 7, 10, 5, 3, 6, 4]
  bars.forEach((b, i) => g.rect(8 + i * 2 + i, 14 - Math.floor(b / 2), 2, b, INK))
  // The bubble dissolves into dither, then into pixels that land on the cards.
  for (let y = 27; y < 35; y++) {
    const level = Math.max(1, 12 - (y - 27) * 1.6)
    g.rect(14, y, 48, 1, level, true)
  }
  g.rect(44, 5, 3, 19, L75, true)
  g.rect(47, 7, 3, 15, L50, true)
  g.rect(50, 9, 3, 11, L25, true)
  g.rect(53, 11, 3, 7, L12, true)
  // Three shop cards.
  const shades = [L25, L50, L75]
  for (let i = 0; i < 3; i++) {
    const x = 2 + i * 21
    g.rect(x, 36, 19, 24, PAPER)
    g.frame(x, 36, 19, 24)
    g.rect(x + 2, 38, 15, 11, shades[i] ?? L50)
    g.frame(x + 2, 38, 15, 11)
    g.disc(x + 9.5, 43.5, 3, PAPER)
    g.disc(x + 9.5, 43.5, 1.5, INK)
    g.rect(x + 2, 51, 11, 2, INK)
    g.rect(x + 2, 54, 7, 1, L50)
    g.rect(x + 13, 54, 4, 4, INK)
    g.rect(x + 14, 55, 2, 2, PAPER)
    g.rect(x + 20, 38, 1, 22, L50, true)
  }
  g.rect(0, 61, 64, 1, INK)
  g.rect(0, 62, 64, 2, L50)
  return g
}

function cafe(): Grid {
  const g = new Grid(64, 64)
  g.rect(4, 8, 56, 49, L12)
  g.frame(4, 8, 56, 49)
  // Sign band with a big cup, saucer and steam.
  g.rect(4, 8, 56, 17, INK)
  g.rect(24, 14, 14, 9, PAPER)
  g.rect(25, 22, 12, 1, PAPER)
  g.rect(26, 15, 10, 2, L50)
  g.ellipse(39, 18, 3, 3, PAPER)
  g.ellipse(39, 18, 1.5, 1.5, INK)
  g.rect(22, 23, 18, 1, PAPER)
  for (const sx of [27, 31, 35]) {
    g.rect(sx, 10, 1, 2, PAPER)
    g.rect(sx + 1, 12, 1, 2, PAPER)
  }
  for (const bx of [8, 52]) {
    g.rect(bx, 12, 4, 1, PAPER)
    g.rect(bx, 15, 4, 1, PAPER)
    g.rect(bx, 18, 4, 1, PAPER)
  }
  awning(g, 3, 27, 58, 6, 5)
  // Window with a pendant lamp, a coffee machine and a pastry case.
  windowPane(g, 7, 38, 31, 17, L25)
  g.rect(22, 39, 1, 3, INK)
  g.ellipse(22.5, 44, 3.5, 2.5, INK)
  g.rect(16, 45, 13, 1, PAPER)
  g.rect(8, 40, 7, 8, INK)
  g.rect(9, 41, 5, 3, PAPER)
  g.rect(10, 46, 3, 2, PAPER)
  g.rect(8, 48, 29, 1, INK)
  g.rect(8, 49, 29, 5, L75)
  for (let i = 0; i < 4; i++) {
    g.ellipse(21 + i * 4.5, 47, 2, 1.2, PAPER)
    g.rect(19 + i * 4.5, 46, 5, 1, INK)
  }
  g.rect(30, 42, 6, 1, INK)
  g.rect(31, 43, 4, 4, PAPER)
  g.frame(31, 43, 4, 4)
  // Door with a bell.
  door(g, 43, 36, 14, 21)
  g.disc(50, 32, 1.5, INK)
  g.rect(50, 28, 1, 3, INK)
  ground(g)
  // Chalkboard sign on the pavement.
  g.poly(
    [
      [1, 57],
      [6, 57],
      [5, 49],
      [2, 49],
    ],
    INK,
  )
  g.rect(3, 51, 2, 1, PAPER)
  g.rect(3, 53, 2, 1, PAPER)
  return g
}

function tailor(): Grid {
  const g = new Grid(64, 64)
  // Gable front with a round spool sign.
  g.polyFrame(
    [
      [2, 17],
      [32, 2],
      [62, 17],
    ],
    L50,
  )
  g.rect(4, 17, 56, 40, L12)
  g.frame(4, 17, 56, 40)
  g.disc(32, 11, 5.5, PAPER)
  g.disc(32, 11, 5.5, PAPER)
  g.ellipse(32, 11, 5, 5, PAPER)
  g.line(28, 8, 36, 8)
  g.line(28, 14, 36, 14)
  g.rect(30, 9, 4, 5, L50)
  g.rect(29, 9, 1, 5, INK)
  g.rect(34, 9, 1, 5, INK)
  g.rect(27, 7, 11, 1, INK)
  g.rect(27, 15, 11, 1, INK)
  for (let y = 5; y <= 17; y++) {
    for (let x = 26; x <= 38; x++) {
      const dx = x + 0.5 - 32
      const dy = y + 0.5 - 11
      const d = dx * dx + dy * dy
      if (d > 30 && d <= 38) g.put(x, y, INK)
    }
  }
  // Tape measure sign band.
  g.rect(4, 18, 56, 8, PAPER)
  g.frame(4, 18, 56, 8)
  for (let x = 6; x < 58; x += 2) g.rect(x, 19, 1, x % 6 === 0 ? 5 : 3, INK)
  g.rect(4, 24, 56, 2, L50)
  g.frame(4, 18, 56, 8)
  // Window: a dress form, bolts of cloth and a hanging shirt.
  windowPane(g, 7, 30, 34, 25, L25)
  g.rect(21, 34, 2, 3, INK)
  g.polyFrame(
    [
      [15, 38],
      [29, 38],
      [31, 42],
      [27, 51],
      [17, 51],
      [13, 42],
    ],
    L50,
  )
  g.rect(21, 38, 2, 13, INK)
  g.rect(21, 51, 2, 3, INK)
  g.rect(17, 54, 10, 1, INK)
  g.rect(14, 41, 3, 1, PAPER)
  g.rect(27, 41, 3, 1, PAPER)
  for (let i = 0; i < 3; i++) {
    g.rect(32, 40 + i * 5, 8, 4, i === 1 ? INK : L75)
    g.rect(32, 40 + i * 5, 8, 1, INK)
    g.rect(32, 43 + i * 5, 8, 1, INK)
    g.rect(33, 41 + i * 5, 1, 2, PAPER)
  }
  g.rect(9, 31, 9, 1, INK)
  g.polyFrame(
    [
      [9, 32],
      [17, 32],
      [17, 38],
      [9, 38],
    ],
    L75,
  )
  // Door with a spool.
  door(g, 45, 30, 13, 27)
  g.rect(49, 44, 6, 1, INK)
  g.rect(50, 45, 4, 4, L50)
  g.rect(49, 49, 6, 1, INK)
  ground(g)
  return g
}

function salon(): Grid {
  const g = new Grid(64, 64)
  g.rect(4, 8, 56, 49, L12)
  g.frame(4, 8, 56, 49)
  g.rect(4, 8, 56, 18, INK)
  // Scissors on the sign.
  g.line(26, 10, 38, 22, PAPER)
  g.line(27, 10, 39, 22, PAPER)
  g.line(38, 10, 26, 22, PAPER)
  g.line(37, 10, 25, 22, PAPER)
  g.ellipse(26.5, 21, 3.5, 3.5, PAPER)
  g.ellipse(26.5, 21, 1.6, 1.6, INK)
  g.ellipse(37.5, 21, 3.5, 3.5, PAPER)
  g.ellipse(37.5, 21, 1.6, 1.6, INK)
  for (const bx of [8, 50]) {
    g.rect(bx, 13, 6, 1, PAPER)
    g.rect(bx, 17, 6, 1, PAPER)
  }
  g.rect(4, 26, 56, 1, INK)
  g.rect(4, 27, 56, 2, L50)
  // Window: salon chair and an oval mirror.
  windowPane(g, 7, 32, 33, 23, L25)
  g.ellipse(29, 42, 7.5, 9.5, INK)
  g.ellipse(29, 42, 6, 8, PAPER)
  g.line(25, 46, 31, 37, L50)
  g.line(27, 47, 33, 38, L50)
  g.rect(10, 41, 3, 8, INK)
  g.rect(10, 48, 11, 3, INK)
  g.rect(14, 51, 3, 3, INK)
  g.rect(11, 54, 9, 1, INK)
  g.rect(18, 46, 3, 2, INK)
  // Door.
  door(g, 43, 32, 11, 25)
  // Barber pole: diagonal stripes in a glass tube with caps.
  for (let y = 32; y < 53; y++) for (let x = 55; x < 60; x++) g.put(x, y, ((x + y) >> 2) & 1 ? INK : PAPER)
  g.frame(55, 32, 5, 21)
  g.rect(54, 30, 7, 2, INK)
  g.rect(54, 53, 7, 2, INK)
  g.disc(57.5, 29, 2.5, INK)
  ground(g)
  return g
}

function grocery(): Grid {
  const g = new Grid(64, 64)
  g.rect(2, 10, 60, 47, L12)
  g.frame(2, 10, 60, 47)
  g.rect(2, 10, 60, 11, INK)
  // An apple on the sign, with dashes for a name.
  g.disc(32, 16, 4, PAPER)
  g.rect(31, 10, 2, 3, PAPER)
  g.rect(33, 11, 3, 1, PAPER)
  g.rect(35, 12, 1, 1, PAPER)
  g.rect(29, 14, 2, 2, INK)
  for (const [lx, w] of [
    [7, 16],
    [41, 16],
  ] as const) {
    g.rect(lx, 14, w, 2, PAPER)
    g.rect(lx + 2, 18, w - 4, 1, L75)
  }
  awning(g, 1, 22, 62, 7, 6, L50)
  // Window with shelves of tins.
  windowPane(g, 6, 34, 36, 21, L25)
  g.rect(7, 42, 34, 1, INK)
  for (let i = 0; i < 8; i++) {
    g.rect(8 + i * 4, 38, 3, 4, i % 2 === 0 ? INK : L50)
    g.rect(8 + i * 4, 38, 3, 1, INK)
  }
  // Crates of fruit on the pavement side of the window.
  for (let i = 0; i < 3; i++) {
    const cx = 7 + i * 12
    g.rect(cx, 49, 11, 7, PAPER)
    g.frame(cx, 49, 11, 7)
    g.rect(cx + 1, 52, 9, 1, INK)
    for (let k = 0; k < 3; k++) {
      const fx = cx + 2 + k * 3.5
      g.disc(fx + 1.2, 47, 2, i === 1 ? INK : L50)
      g.disc(fx + 1.2, 47, 2, i === 1 ? INK : L50)
      g.frame(Math.floor(fx), 45, 1, 1, INK)
    }
  }
  door(g, 47, 34, 13, 23)
  g.rect(52, 44, 4, 1, INK)
  ground(g)
  return g
}

function computer(): Grid {
  const g = new Grid(64, 64)
  // Desk.
  g.rect(0, 53, 64, 2, INK)
  g.rect(0, 55, 64, 9, L25)
  g.rect(0, 55, 64, 1, L75)
  // Monitor shell, with shading on the right and the underside.
  g.roundRect(5, 4, 42, 36, PAPER)
  g.frame(5, 4, 42, 36)
  g.rect(44, 5, 2, 34, L50, true)
  g.rect(6, 37, 40, 2, L50, true)
  // Screen: bezel, then a dark dithered glass with a deck of cards on it.
  g.rect(9, 8, 34, 25, INK)
  g.rect(11, 10, 30, 21, L75)
  g.rect(11, 10, 30, 1, L50, true)
  g.frame(11, 10, 30, 21, INK)
  for (let i = 2; i >= 0; i--) {
    const ox = 15 + i * 3
    const oy = 14 - i * 2 + 2
    g.rect(ox, oy, 16, 11, PAPER)
    g.frame(ox, oy, 16, 11)
  }
  g.rect(15, 16, 16, 11, PAPER)
  g.frame(15, 16, 16, 11)
  g.rect(17, 18, 12, 4, L50)
  g.frame(17, 18, 12, 4)
  g.rect(17, 24, 9, 1, INK)
  g.rect(17, 26, 6, 1, L50)
  g.rect(33, 24, 2, 3, INK)
  // Glare and the badge strip.
  g.line(35, 12, 38, 12, PAPER)
  g.line(35, 13, 36, 13, PAPER)
  g.rect(9, 34, 14, 1, L50)
  g.rect(38, 34, 5, 2, INK)
  g.rect(40, 35, 1, 1, PAPER)
  // Base unit with a disk slot.
  g.rect(3, 41, 46, 11, PAPER)
  g.frame(3, 41, 46, 11)
  g.rect(4, 49, 44, 2, L50, true)
  g.rect(7, 44, 18, 2, INK)
  g.rect(8, 45, 16, 1, PAPER)
  g.rect(7, 48, 18, 1, L50)
  g.rect(36, 44, 9, 1, INK)
  g.rect(36, 46, 9, 1, INK)
  g.rect(36, 48, 9, 1, INK)
  g.rect(31, 44, 3, 2, INK)
  // Keyboard: keys drawn as dither rows.
  g.rect(1, 56, 38, 7, PAPER)
  g.frame(1, 56, 38, 7)
  for (let r = 0; r < 3; r++) g.rect(3, 58 + r * 2 - (r > 0 ? 0 : 0), 34, 1, L75)
  g.rect(10, 61, 20, 1, INK)
  // A fanned deck of real-looking cards, pivoting at the bottom.
  const fan: [number, number][] = [
    [-24, L25],
    [-6, L50],
    [12, PAPER],
  ]
  for (const [deg, fill] of fan) {
    const pts: Point[] = rotatedRect(56, 62, 9, 15, deg)
    g.polyFrame(pts, fill === PAPER ? PAPER : fill)
  }
  const top = rotatedRect(56, 62, 9, 15, 12)
  g.polyFrame(top, PAPER)
  const [tl, tr] = [top[0]!, top[1]!]
  const along = (t: number, u: number): Point => [
    tl[0] + (tr[0] - tl[0]) * t + (top[3]![0] - tl[0]) * u,
    tl[1] + (tr[1] - tl[1]) * t + (top[3]![1] - tl[1]) * u,
  ]
  const a = along(0.2, 0.2)
  const b = along(0.8, 0.2)
  g.line(a[0], a[1], b[0], b[1])
  const c = along(0.2, 0.4)
  const d = along(0.6, 0.4)
  g.line(c[0], c[1], d[0], d[1], L50)
  return g
}

function phone(): Grid {
  const g = new Grid(64, 64)
  // Soft dithered halo behind the phone.
  g.ellipse(32, 33, 30, 29, L12)
  g.ellipse(32, 33, 24, 24, L25, true)
  // Phone body and screen.
  g.roundRect(17, 3, 30, 58, INK)
  g.rect(19, 8, 26, 46, PAPER)
  g.rect(19, 8, 26, 46, L12, true)
  g.rect(28, 5, 8, 1, PAPER)
  g.disc(32, 57.5, 1.8, PAPER)
  g.rect(46, 18, 1, 8, L50)
  // Padlock: shackle, body, keyhole.
  g.ellipse(32, 24, 7, 7, INK)
  g.ellipse(32, 24, 4.5, 4.5, PAPER)
  g.rect(20, 28, 24, 9, PAPER)
  g.rect(23, 27, 18, 13, INK)
  g.rect(24, 28, 16, 1, L50)
  g.disc(32, 32.5, 2.2, PAPER)
  g.rect(31, 33, 2, 4, PAPER)
  // Two small cards locked inside the phone.
  for (let i = 0; i < 2; i++) {
    const x = 22 + i * 10
    g.rect(x, 43, 9, 8, PAPER)
    g.frame(x, 43, 9, 8)
    g.rect(x + 1, 44, 7, 3, i === 0 ? L50 : L75)
    g.rect(x + 1, 48, 5, 1, INK)
  }
  // Sparkles.
  for (const [sx, sy] of [
    [6, 12],
    [56, 20],
    [8, 46],
    [55, 50],
  ] as const) {
    g.rect(sx, sy - 2, 1, 5, INK)
    g.rect(sx - 2, sy, 5, 1, INK)
  }
  return g
}

const BUILDERS: Readonly<Record<SceneId, () => Grid>> = {
  shop,
  say,
  cafe,
  tailor,
  salon,
  grocery,
  computer,
  phone,
}

export const SCENE_IDS = Object.keys(BUILDERS) as SceneId[]

const cache = new Map<SceneId, { path: string; size: number }>()

/** The merged path of a scene, built once on first use. */
export function scenePath(id: SceneId): { path: string; size: number } {
  const hit = cache.get(id)
  if (hit) return hit
  const g = BUILDERS[id]()
  const built = { path: g.toPath(), size: g.w }
  cache.set(id, built)
  return built
}

/** The grid itself, for tests and tooling. */
export function sceneGrid(id: SceneId): Grid {
  return BUILDERS[id]()
}
