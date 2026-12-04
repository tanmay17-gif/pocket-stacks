/**
 * Shop scene: an original 1-bit shopfront drawn from rectangles on a 64 x 40 grid.
 * The kind (cafe, tailor, salon, grocery or a general shop) comes from simple words
 * in the shop name and the product categories. Pure and deterministic: no Math.random,
 * no Date, no DOM. Tones map to theme variables in CSS; this file holds no colours.
 */
export type ShopKind = 'cafe' | 'tailor' | 'salon' | 'grocery' | 'shop'
/** ink = solid ink, paper = solid paper, dither = 1-cell checker of ink on paper, accent = the theme's main colour. */
export type SceneTone = 'ink' | 'paper' | 'dither' | 'accent'
export interface SceneRect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly tone: SceneTone
}
export const SCENE_WIDTH = 64
export const SCENE_HEIGHT = 40
const KIND_WORDS: readonly (readonly [Exclude<ShopKind, 'shop'>, readonly string[]])[] = [
  ['cafe', ['cafe', 'coffee', 'espresso', 'tea', 'bakery', 'baker', 'bake', 'bistro', 'brew', 'roast', 'pastry', 'bread', 'cake', 'donut', 'diner', 'latte', 'chai', 'juice']],
  ['tailor', ['tailor', 'tailoring', 'stitch', 'sew', 'sewing', 'alteration', 'fabric', 'textile', 'couture', 'garment', 'dress', 'suit', 'boutique', 'seamstress', 'knit']],
  ['salon', ['salon', 'hair', 'haircut', 'barber', 'beauty', 'nail', 'spa', 'makeup', 'braid', 'lash', 'wax', 'cut', 'style']],
  ['grocery', ['grocery', 'grocer', 'market', 'mart', 'fruit', 'veg', 'vegetable', 'produce', 'farm', 'organic', 'supermarket', 'kirana', 'food', 'fresh']],
]
function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 0)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
}
/** Picks the scene from whole words. The shop name counts first, then the categories; the first match in list order wins. */
export function shopKind(shopName: string, categories: readonly string[] = []): ShopKind {
  for (const source of [words(shopName), categories.flatMap(words)]) {
    const set = new Set(source)
    for (const [kind, list] of KIND_WORDS) if (list.some((w) => set.has(w))) return kind
  }
  return 'shop'
}
const r = (x: number, y: number, w: number, h: number, tone: SceneTone): SceneRect => ({ x, y, w, h, tone })
/** Building shared by every kind: sky ground line, wall, striped awning, two windows, a door and the pavement. */
function frame(): SceneRect[] {
  const out: SceneRect[] = [r(0, 0, 64, 40, 'paper'), r(3, 4, 58, 31, 'ink'), r(4, 5, 56, 29, 'paper')]
  for (let i = 0; i < 14; i++) out.push(r(4 + i * 4, 5, 4, 6, i % 2 === 0 ? 'accent' : 'paper'))
  out.push(r(4, 11, 56, 1, 'ink'))
  for (let i = 0; i < 14; i++) out.push(r(4 + i * 4, 12, 2, 1, 'ink'))
  // windows
  out.push(r(7, 15, 18, 15, 'ink'), r(8, 16, 16, 13, 'paper'), r(39, 15, 18, 15, 'ink'), r(40, 16, 16, 13, 'paper'))
  // door
  out.push(r(28, 15, 8, 19, 'ink'), r(29, 16, 6, 18, 'paper'), r(30, 17, 4, 7, 'dither'), r(33, 26, 1, 2, 'ink'))
  // pavement
  out.push(r(0, 35, 64, 5, 'ink'), r(0, 36, 64, 1, 'paper'), r(0, 38, 64, 2, 'dither'))
  return out
}
function cafe(): SceneRect[] {
  return [
    // cup on a saucer with steam
    r(12, 22, 7, 6, 'ink'), r(13, 23, 5, 4, 'dither'), r(19, 23, 2, 1, 'ink'), r(20, 24, 1, 2, 'ink'), r(19, 26, 1, 1, 'ink'),
    r(10, 28, 12, 1, 'ink'), r(13, 18, 1, 3, 'ink'), r(16, 17, 1, 3, 'ink'), r(14, 20, 1, 1, 'ink'),
    // table with a chair
    r(43, 24, 10, 1, 'ink'), r(47, 25, 2, 4, 'ink'), r(45, 29, 6, 1, 'ink'), r(54, 21, 1, 9, 'ink'), r(54, 25, 2, 1, 'ink'),
    r(44, 21, 3, 3, 'accent'),
  ]
}
function tailor(): SceneRect[] {
  const out: SceneRect[] = [
    // dress form on a stand
    r(14, 17, 3, 3, 'ink'), r(12, 20, 7, 7, 'ink'), r(13, 21, 5, 5, 'dither'), r(15, 27, 1, 3, 'ink'), r(12, 29, 7, 1, 'ink'),
    // spool of thread
    r(45, 20, 8, 2, 'ink'), r(46, 22, 6, 6, 'accent'), r(45, 28, 8, 2, 'ink'), r(48, 22, 1, 6, 'paper'),
  ]
  // scissors drawn as a diagonal cross
  for (let i = 0; i < 5; i++) out.push(r(42 + i, 17 + i, 1, 1, 'ink'), r(46 - i, 17 + i, 1, 1, 'ink'))
  return out
}
function salon(): SceneRect[] {
  return [
    // mirror
    r(11, 17, 10, 12, 'ink'), r(12, 18, 8, 10, 'paper'), r(13, 19, 2, 5, 'dither'), r(15, 29, 2, 1, 'ink'),
    // chair
    r(43, 18, 3, 9, 'ink'), r(43, 26, 10, 2, 'accent'), r(52, 24, 2, 2, 'ink'), r(47, 28, 2, 2, 'ink'), r(44, 30, 8, 1, 'ink'),
    // comb
    r(49, 19, 6, 1, 'ink'), r(49, 20, 1, 2, 'ink'), r(51, 20, 1, 2, 'ink'), r(53, 20, 1, 2, 'ink'),
  ]
}
function grocery(): SceneRect[] {
  return [
    // crate of fruit
    r(9, 21, 4, 3, 'accent'), r(14, 20, 4, 4, 'ink'), r(19, 21, 4, 3, 'accent'),
    r(8, 24, 16, 6, 'ink'), r(9, 25, 14, 4, 'dither'),
    // shelves with jars
    r(42, 19, 14, 1, 'ink'), r(42, 24, 14, 1, 'ink'), r(42, 29, 14, 1, 'ink'),
    r(43, 16, 3, 3, 'accent'), r(48, 17, 3, 2, 'ink'), r(53, 16, 2, 3, 'accent'),
    r(43, 21, 2, 3, 'ink'), r(47, 21, 4, 3, 'accent'), r(52, 22, 3, 2, 'ink'),
    r(44, 26, 4, 3, 'ink'), r(50, 25, 3, 4, 'accent'),
  ]
}
function general(): SceneRect[] {
  return [
    // stacked boxes
    r(9, 24, 9, 6, 'ink'), r(10, 25, 7, 4, 'dither'), r(11, 18, 6, 6, 'ink'), r(12, 19, 4, 4, 'paper'), r(13, 21, 2, 1, 'accent'),
    // hanging bag and a lamp
    r(46, 16, 1, 5, 'ink'), r(43, 21, 7, 9, 'accent'), r(44, 22, 5, 1, 'paper'), r(53, 17, 1, 8, 'ink'), r(51, 25, 5, 2, 'ink'), r(52, 27, 3, 3, 'dither'),
  ]
}
const BUILDERS: Readonly<Record<ShopKind, () => SceneRect[]>> = { cafe, tailor, salon, grocery, shop: general }
export interface SceneSpec {
  readonly kind: ShopKind
  readonly width: number
  readonly height: number
  readonly rects: readonly SceneRect[]
}
/** The same kind always gives the same rectangles, drawn back to front. */
export function shopScene(kind: ShopKind): SceneSpec {
  return { kind, width: SCENE_WIDTH, height: SCENE_HEIGHT, rects: [...frame(), ...BUILDERS[kind]()] }
}
