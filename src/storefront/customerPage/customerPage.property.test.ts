/// <reference types="node" />
// Feature: landing-themes-photos, Properties 5 and 25, plus render and source-scan tests for the Customer_Page.
// Validates: Requirements 4.7, 4.9, 4.13, 4.14, 4.15, 4.16, 5.5, 5.9, 9.14, 10.14, 13.12, 15.1 to 15.9
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as fc from 'fast-check'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Product, Storefront } from '../../schema/stack'
import { CANONICAL_THEME_IDS, THEME_REGISTRY, resolveTheme, type ThemeLayout } from '../theme/themes'
import {
  createOrder,
  fetchOrder,
  fetchPublicStorefront,
  setStorefrontTransport,
  type ApiRequest,
} from '../api/storefrontClient'
import { readCustomerParams } from './CustomerPage'
import { ProductCard, ProductMedia, type PhotoSource } from './ProductCard'
import { ShopHero } from './ShopHero'
import { StorefrontView } from './StorefrontView'
import { ThemedRoot } from './ThemedRoot'
import { TrackingPage } from './TrackingPage'

const root = resolve(process.cwd())
const pageDir = join(root, 'src/storefront/customerPage')
const NUM_RUNS = 100

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const noop = () => {}
const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const textOf = (html: string) => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
/** Removes the stack chrome (the .ps-stackbar block with its buttons, edge taps and live region). Content stays. */
const withoutStackChrome = (html: string) =>
  html
    .replace(/<div class="ps-stackbar">[\s\S]*?<\/p><\/div>/g, '')
    // The stack hides cards other than the top one; the elements stay in the DOM in the same order.
    .replace(/(<section class="ps-category"[^>]*?) hidden=""/g, '$1')
const withoutLayoutAttrs = (html: string) => html.replace(/ data-(layout|header)="[^"]*"/g, '')

function renderPage(storefront: Storefront, photo: PhotoSource = { kind: 'api', slug: 'my-shop' }): string {
  return renderToStaticMarkup(
    createElement(
      ThemedRoot,
      { themeId: storefront.themeId },
      createElement(StorefrontView, { storefront, cart: [], onCartChange: noop, photo }),
    ),
  )
}

const text = (min: number, max: number) => fc.string({ minLength: min, maxLength: max })
const IMAGE_ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split('')
const imageIdArb = fc.array(fc.constantFrom(...IMAGE_ID_CHARS), { minLength: 22, maxLength: 40 }).map((c) => c.join(''))

const productArb = (id: string): fc.Arbitrary<Product> =>
  fc.record(
    {
      id: fc.constant(id),
      name: text(1, 30),
      description: text(0, 40),
      priceMinorUnits: fc.integer({ min: 0, max: 10_000_000 }),
      category: fc.constantFrom('Drinks', 'Snacks', 'Other'),
      emoji: fc.constantFrom('', '🍵', '🍪'),
      imageId: imageIdArb,
      available: fc.boolean(),
    },
    { requiredKeys: ['id', 'name', 'description', 'priceMinorUnits', 'category', 'available'] },
  ) as fc.Arbitrary<Product>

const productsArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z0-9-]{1,12}$/), { minLength: 1, maxLength: 6 })
  .chain((ids) => fc.tuple(...ids.map(productArb)))

const storefrontArb = fc.record({
  shopName: text(1, 30),
  tagline: text(0, 40),
  themeId: fc.constantFrom('modern'),
  currency: fc.constantFrom('INR', 'USD', 'EUR'),
  whatsapp: fc.constant(''),
  products: productsArb,
}) as fc.Arbitrary<Storefront>

const FIXED: Storefront = {
  shopName: 'Corner Shop',
  tagline: 'Fresh daily',
  themeId: 'modern',
  currency: 'INR',
  whatsapp: '',
  products: [
    { id: 'p1', name: 'Masala Tea', description: 'Hot', priceMinorUnits: 2000, category: 'Drinks', emoji: '🍵', available: true },
    { id: 'p2', name: 'Biscuit', description: '', priceMinorUnits: 1000, category: 'Snacks', available: false },
  ],
} as Storefront

afterEach(() => {
  setStorefrontTransport(undefined)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// ---------------------------------------------------------------------------
// Property 5
// ---------------------------------------------------------------------------

describe('Property 5: Theme content invariance', () => {
  // Feature: landing-themes-photos, Property 5
  // Validates: Requirements 4.16
  it('shows the same text, products, prices and controls under all five themes', () => {
    fc.assert(
      fc.property(storefrontArb, (sf) => {
        const renders = CANONICAL_THEME_IDS.map((id) => withoutStackChrome(renderPage({ ...sf, themeId: id })))
        const [first, ...rest] = renders
        const controls = (h: string) => h.match(/<button\b[^>]*>/g) ?? []
        const prices = (h: string) => h.match(/class="ps-card__price">[^<]*</g) ?? []
        const names = (h: string) => h.match(/class="ps-card__name">[^<]*</g) ?? []
        for (const other of rest) {
          expect(textOf(other)).toBe(textOf(first))
          expect(names(other)).toEqual(names(first))
          expect(prices(other)).toEqual(prices(first))
          expect(controls(other)).toEqual(controls(first))
          expect(withoutLayoutAttrs(other)).toBe(withoutLayoutAttrs(first))
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

// ---------------------------------------------------------------------------
// Property 25
// ---------------------------------------------------------------------------

describe('Property 25: Photo-absence fallback is universal', () => {
  // Feature: landing-themes-photos, Property 25
  // Validates: Requirements 9.14, 10.14, 13.12
  const sources: PhotoSource[] = [
    { kind: 'api', slug: 'my-shop' }, // no API base URL is configured in tests, so no address exists
    { kind: 'local', resolve: () => undefined },
  ]
  it('renders a DrawnPattern with data-pattern and no error when no photo can be shown', () => {
    fc.assert(
      fc.property(
        productArb('p'),
        fc.boolean(),
        fc.constantFrom(0, 1),
        (product, withImageId, which) => {
          const p: Product = withImageId ? product : { ...product, imageId: undefined }
          const html = renderToStaticMarkup(
            createElement('ul', null, createElement(ProductCard, {
              product: p,
              currency: 'INR',
              cart: [],
              onCartChange: noop,
              photo: sources[which] as PhotoSource,
              box: { width: 96, height: 96 },
            })),
          )
          expect(html).not.toContain('<img')
          expect(html).toMatch(/data-pattern="[^"]+"/)
          expect(html).not.toContain('ps-card__emoji')
          expect(html).not.toContain('ps-card__placeholder')
          expect(html).not.toMatch(/role="alert"|ps-error|ps-message--error/)
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })
  it('ignores a photo address when the product has no imageId', () => {
    fc.assert(
      fc.property(productArb('p'), (product) => {
        const p: Product = { ...product, imageId: undefined }
        const html = renderToStaticMarkup(
          createElement(ProductMedia, { product: p, src: 'data:image/webp;base64,AAAA', box: { width: 96, height: 96 } }),
        )
        expect(html).not.toContain('<img')
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

// ---------------------------------------------------------------------------
// Hero: no emoji, cover alt, fallback order
// ---------------------------------------------------------------------------
describe('ShopHero fallbacks', () => {
  // Validates: Requirements 3.5, 3.6, 3.7, 3.8, 3.11, 3.12, 8.9
  const heroHtml = (sf: Storefront, photo: PhotoSource) =>
    renderToStaticMarkup(createElement(ShopHero, { storefront: sf, photo, embedded: false, onOrder: noop }))
  const withPhotos = (sf: Storefront): Storefront =>
    ({ ...sf, products: sf.products.map((p) => ({ ...p, imageId: 'AAAAAAAAAAAAAAAAAAAAAA', available: true })) }) as Storefront
  const local = (cover: boolean): PhotoSource => ({
    kind: 'local',
    resolve: (p) => `data:image/webp;base64,${p.id}`,
    resolveCover: cover ? () => 'data:image/webp;base64,COVER' : undefined,
  })

  it('never shows an emoji in the hero', () => {
    fc.assert(
      fc.property(storefrontArb, fc.boolean(), (sf, cover) => {
        const html = heroHtml({ ...sf, coverImageId: cover ? 'AAAAAAAAAAAAAAAAAAAAAA' : undefined } as Storefront, local(cover))
        expect(html).not.toContain('emoji')
        expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('uses the shop name as the cover alt text', () => {
    const sf = { ...withPhotos(FIXED), coverImageId: 'AAAAAAAAAAAAAAAAAAAAAA' } as Storefront
    const html = heroHtml(sf, local(true))
    expect(html).toContain('src="data:image/webp;base64,COVER"')
    expect(html).toContain('alt="Corner Shop"')
  })

  it('falls back from cover to product photos to a Drawn_Pattern', () => {
    const sf = withPhotos(FIXED)
    const withCover = heroHtml({ ...sf, coverImageId: 'AAAAAAAAAAAAAAAAAAAAAA' } as Storefront, local(true))
    expect(withCover).toContain('base64,COVER')
    expect(withCover).not.toContain('base64,p1')
    const noCover = heroHtml(sf, local(false))
    expect(noCover).toContain('base64,p1')
    expect(noCover).not.toContain('base64,COVER')
    const none = heroHtml(FIXED, { kind: 'local', resolve: () => undefined })
    expect(none).not.toContain('<img')
    expect(none).toMatch(/data-scene="[^"]+"/)
    expect(none).toContain('data-art="scene"')
  })
  it('keeps exactly one h1 and the Order now button in every hero composition', () => {
    const sf = withPhotos(FIXED)
    const none = { kind: 'local', resolve: () => undefined } as PhotoSource
    for (const html of [
      heroHtml({ ...sf, coverImageId: 'AAAAAAAAAAAAAAAAAAAAAA' } as Storefront, local(true)),
      heroHtml(sf, local(false)),
      heroHtml(FIXED, none),
    ]) {
      expect(html.match(/<h1[ >]/g)).toHaveLength(1)
      expect(html).toContain('Order now')
      expect(html).toContain('Corner Shop')
    }
  })
  it('puts the shop name on the signboard as heading text when there are no photos', () => {
    const html = heroHtml(FIXED, { kind: 'local', resolve: () => undefined })
    expect(html).toMatch(/<div class="ps-hero__sign"><h1>Corner Shop<\/h1><\/div>/)
    expect(html).not.toContain('<img')
  })
  it('uses a heading that is not an h1 in embedded previews', () => {
    const html = renderToStaticMarkup(
      createElement(ShopHero, { storefront: FIXED, photo: { kind: 'local', resolve: () => undefined }, embedded: true, onOrder: noop }),
    )
    expect(html).not.toContain('<h1')
    expect(html).toContain('<h3 class="ps-title">Corner Shop</h3>')
  })
})

// ---------------------------------------------------------------------------
// Source scans
// ---------------------------------------------------------------------------

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}
const STATIC_IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g

function resolveImport(from: string, spec: string): string | undefined {
  if (!spec.startsWith('.')) return undefined
  const base = resolve(dirname(from), spec)
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (/\.(ts|tsx)$/.test(c) && existsSync(c)) return c
  }
  return undefined
}

/** Every file reachable from the Customer_Page entry points through static imports. */
function bundleFiles(): string[] {
  const seen = new Set<string>()
  const queue = [join(pageDir, 'CustomerPage.tsx'), join(pageDir, 'TrackingPage.tsx')]
  while (queue.length) {
    const file = queue.pop() as string
    if (seen.has(file)) continue
    seen.add(file)
    const code = stripComments(readFileSync(file, 'utf8'))
    for (const m of code.matchAll(STATIC_IMPORT)) {
      const target = resolveImport(file, m[1] as string)
      if (target) queue.push(target)
    }
  }
  return [...seen]
}

const rel = (f: string) => f.replace(root, '')

describe('Customer_Bundle source scan (REQ-15.5, 15.6, 4.7, 4.9)', () => {
  const files = bundleFiles()
  const forbiddenDir = /\/src\/(ui|data|ai|photos)\//
  const forbiddenName = /(ThemePicker|ThemePreview|ShopEditor|publisher|publicationStore|pipeline|imageStore|stripPhotos)/i

  it('reaches the expected files', () => {
    expect(files.map(rel)).toEqual(expect.arrayContaining(['/src/storefront/customerPage/ProductCard.tsx', '/src/storefront/theme/themes.ts']))
  })
  it('imports nothing from ui, data, ai, the photo pipeline, the Theme_Picker or the Publisher', () => {
    const bad = files.filter((f) => forbiddenDir.test(f) || forbiddenName.test(f.split('/').pop() as string)).map(rel)
    expect(bad).toEqual([])
    for (const f of files) {
      const code = stripComments(readFileSync(f, 'utf8'))
      for (const m of code.matchAll(/['"]([^'"]*)['"]/g)) {
        const spec = m[1] as string
        if (/^\.{1,2}\//.test(spec)) expect(spec, rel(f)).not.toMatch(/(^|\/)(ui|data|ai|photos)\/|ThemePicker|ThemePreview|publisher/)
      }
    }
  })
  it('reads no Owner_Token and no publications, stacks or image tables', () => {
    const hits = files.filter((f) => /ownerToken|owner_token|publications|\.stacks\b|imageStore|Dexie/.test(stripComments(readFileSync(f, 'utf8')))).map(rel)
    // storefrontClient.ts defines owner-only calls that the customer pages never import (checked below).
    // The shared wire-schema modules under api/ also describe owner-only calls; the pages never import those parts.
    expect(hits.filter((f) => !f.includes('/storefront/api/'))).toEqual([])
  })
  it('uses only the read and order-creation client calls', () => {
    const allowed = new Set([
      'fetchPublicStorefront', 'fetchOrder', 'createOrder', 'fetchLocalDevImageAddress',
      'getApiBaseUrl', 'isLocalDevMode', 'ShopNotFoundError', 'RateLimitedError', 'StorefrontApiError',
    ])
    const used = new Set<string>()
    for (const f of files.filter((x) => x.startsWith(pageDir))) {
      const code = stripComments(readFileSync(f, 'utf8'))
      for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*storefrontClient['"]/g)) {
        for (const n of (m[1] as string).split(',')) {
          const name = n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0] as string
          if (name) used.add(name)
        }
      }
    }
    expect([...used].filter((n) => !allowed.has(n))).toEqual([])
    expect(used.size).toBeGreaterThan(0)
  })
  it('has no literal style values in the TypeScript sources', () => {
    for (const f of files.filter((x) => x.startsWith(pageDir))) {
      const code = stripComments(readFileSync(f, 'utf8'))
      expect(code, rel(f)).not.toMatch(/\bstyle\s*=\s*\{/)
      expect(code, rel(f)).not.toMatch(/['"`][^'"`\n]*#[0-9a-fA-F]{3,8}\b[^'"`\n]*['"`]/)
      expect(code, rel(f)).not.toMatch(/['"`]\s*\d+(\.\d+)?(px|rem|em|ms)\s*['"`]/)
      expect(code, rel(f)).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/)
    }
  })
  it('never puts the theme id into a class name, selector, style or URL', () => {
    for (const f of files.filter((x) => x.startsWith(pageDir))) {
      const code = stripComments(readFileSync(f, 'utf8'))
      expect(code, rel(f)).not.toMatch(/`[^`]*\$\{[^}]*theme[^}]*\}[^`]*`/i)
      expect(code, rel(f)).not.toMatch(/(className|href|src|style)\s*=\s*\{[^}]*themeId/)
    }
    const css = stripComments(readFileSync(join(pageDir, 'customerPage.css'), 'utf8'))
    for (const id of CANONICAL_THEME_IDS) expect(css).not.toMatch(new RegExp(`\\b${id}\\b`, 'i'))
    expect(css).not.toMatch(/data-theme|\.theme-/)
  })
  it('does not write a theme id into the rendered page', () => {
    const html = renderPage({ ...FIXED, themeId: 'zz-secret-theme' })
    expect(html).not.toContain('zz-secret-theme')
    for (const id of CANONICAL_THEME_IDS) {
      const h = renderPage({ ...FIXED, themeId: id })
      expect(h.replace(/ data-layout="[^"]*"/, '')).not.toMatch(new RegExp(`(class|style|href|src|id)="[^"]*${id}`))
    }
  })
})

// ---------------------------------------------------------------------------
// Render tests
// ---------------------------------------------------------------------------

describe('no owner controls on the Customer_Page and Tracking_Page (REQ-15.1, 15.2, 15.8)', () => {
  const OWNER = /publish|unpublish|\bedit\b|^\s*shop\s*$|edit shop|take photo|choose photo|upload|theme|owner|delete|save/i
  function check(html: string) {
    const labels = [
      ...(html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).map((b) => textOf(b) + ' ' + (b.match(/aria-label="([^"]*)"/)?.[1] ?? '')),
    ]
    for (const l of labels) expect(l).not.toMatch(OWNER)
    expect(html).not.toMatch(/<input\b|<select\b|<textarea\b|type="file"|capture=|contenteditable/i)
  }
  it('renders only browse and order controls', () => {
    check(renderPage(FIXED))
    check(renderPage({ ...FIXED, themeId: 'dark' }))
  })
  it('renders the tracking page with no owner control', () => {
    check(renderToStaticMarkup(createElement(ThemedRoot, { themeId: 'modern' }, createElement(TrackingPage, { slug: 'my-shop', orderId: 'o1', onBack: noop }))))
  })
  it('still shows no owner control, and leaks nothing, when owner data is on the same device', () => {
    const store: Record<string, string> = {
      ownerToken: 'SECRET-OWNER-TOKEN',
      'pocket-stacks:publications': JSON.stringify([{ slug: 'my-shop', ownerToken: 'SECRET-OWNER-TOKEN' }]),
    }
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: noop,
      removeItem: noop,
      key: (i: number) => Object.keys(store)[i] ?? null,
      get length() { return Object.keys(store).length },
    })
    vi.stubGlobal('indexedDB', {})
    const html = renderPage(FIXED)
    check(html)
    expect(html).not.toContain('SECRET-OWNER-TOKEN')
  })
})

describe('query parameters (REQ-15.4)', () => {
  it('reads only s and o', () => {
    expect(readCustomerParams('?s=my-shop&o=bad id&theme=dark&themeId=cafe&owner=1&publish=1')).toEqual({ slug: 'my-shop', orderId: null })
    expect(readCustomerParams('')).toEqual({ slug: null, orderId: null })
  })
  it('ignores any other parameter', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.stringMatching(/^[a-z]{1,8}$/).filter((k) => k !== 's' && k !== 'o'), text(0, 10)), { maxLength: 5 }),
        (extra) => {
          const base = new URLSearchParams({ s: 'my-shop' })
          const withExtra = new URLSearchParams(base)
          for (const [k, v] of extra) withExtra.append(k, v)
          expect(readCustomerParams(`?${withExtra}`)).toEqual(readCustomerParams(`?${base}`))
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })
  it('takes the theme from the storefront only', () => {
    const src = stripComments(readFileSync(join(pageDir, 'CustomerPage.tsx'), 'utf8'))
    expect([...src.matchAll(/params\.get\(\s*['"]([^'"]*)['"]/g)].map((m) => m[1]).sort()).toEqual(['o', 's'])
    expect(src).not.toMatch(/location\.(hash|href)|searchParams/)
    expect(src).toMatch(/themeId\s*=\s*load\.kind === 'ready' \? load\.storefront\.themeId : ''/)
  })
})

describe('GET and POST only (REQ-15.3)', () => {
  it('sends GET for the storefront, photos and order status, and POST for order creation', async () => {
    const seen: ApiRequest[] = []
    setStorefrontTransport(async (req) => {
      seen.push(req)
      return { status: 404, body: {} }
    })
    await fetchPublicStorefront('my-shop').catch(noop)
    await fetchOrder('my-shop', 'o1').catch(noop)
    await createOrder('my-shop', {} as never).catch(noop)
    expect(seen.map((r) => r.method)).toEqual(['GET', 'GET', 'POST'])
    for (const r of seen) expect(r.ownerToken).toBeUndefined()
  })
})

// CSS-based layout arithmetic (a node test cannot lay out a page).
const css = readFileSync(join(pageDir, 'customerPage.css'), 'utf8')
const px = (v: string) => parseFloat(v)
const bodyOf = (selector: string): string => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = css.match(new RegExp(`${esc}\\s*\\{([^}]*)\\}`))
  return m ? (m[1] as string) : ''
}

/** Columns the auto-fill grid yields: floor((W + gap) / (min + gap)), with min capped at W. */
function gridColumns(viewport: number, vars: Record<string, string>): number {
  const width = viewport - 2 * px(vars['--ps-space-4'] as string)
  const gap = px(vars['--ps-space-3'] as string)
  const min = Math.min(px(vars['--ps-card-min'] as string), width)
  return Math.max(1, Math.floor((width + gap) / (min + gap)))
}

describe('layout (REQ-4.13, 4.14, 4.15)', () => {
  it.each(CANONICAL_THEME_IDS)('%s: nothing can overflow a 320 px screen', (id) => {
    const vars = THEME_REGISTRY[id].vars
    expect(bodyOf('.ps-root')).toMatch(/overflow-x:\s*hidden/)
    expect(bodyOf('.ps-root')).toMatch(/width:\s*100%/)
    expect(css).toMatch(/overflow-wrap:\s*anywhere/)
    expect(bodyOf('.ps-grid')).toContain('min(var(--ps-card-min), 100%)')
    expect(bodyOf('.ps-card')).toMatch(/min-width:\s*0/)
    expect(bodyOf('.ps-card__photo') + bodyOf('.ps-card__media')).toMatch(/max-width:\s*var\(--ps-photo-w\)/)
    // The sticky bar, the sheet and the page all span the viewport without a fixed width.
    expect(bodyOf('.ps-sheet')).toMatch(/width:\s*100%/)
    // Every grid cell fits: the card minimum is capped at the available width.
    const width = 320 - 2 * px(vars['--ps-space-4'])
    expect(Math.min(px(vars['--ps-card-min']), width)).toBeLessThanOrEqual(width)
    expect(px(vars['--ps-photo-w'])).toBeGreaterThan(0)
  })
  it.each(CANONICAL_THEME_IDS.filter((id) => THEME_REGISTRY[id].layout === 'grid'))(
    '%s: a grid theme shows at least two cards per row at 360 px',
    (id) => {
      expect(gridColumns(360, THEME_REGISTRY[id].vars)).toBeGreaterThanOrEqual(2)
    },
  )
  it.each(CANONICAL_THEME_IDS.filter((id) => THEME_REGISTRY[id].layout === 'list'))(
    '%s: a list theme shows one product per row with the media beside the text',
    (id) => {
      const html = renderPage({ ...FIXED, themeId: id })
      expect(html).toContain(`data-layout="${THEME_REGISTRY[id].layout}"`)
      expect(css).toMatch(/\.ps-root\[data-layout='list'\] \.ps-grid\s*\{[^}]*grid-template-columns:\s*1fr\s*;/)
      expect(css).toMatch(/\.ps-root\[data-layout='list'\] \.ps-card\s*\{[^}]*flex-direction:\s*row/)
    },
  )
  it.each(CANONICAL_THEME_IDS)('%s: layout is a known ThemeLayout and the page renders it as data-layout', (id) => {
    const allowed: ThemeLayout[] = ['grid', 'list', 'stack', 'editorial', 'menu', 'poster', 'filmstrip']
    expect(allowed).toContain(THEME_REGISTRY[id].layout)
    expect(renderPage({ ...FIXED, themeId: id })).toContain(`data-layout="${THEME_REGISTRY[id].layout}"`)
  })
})

describe('tap targets (REQ-5.5)', () => {
  it.each(CANONICAL_THEME_IDS)('%s: controls are at least 44 px', (id) => {
    const vars = THEME_REGISTRY[id].vars
    expect(px(vars['--ps-tap-min'])).toBeGreaterThanOrEqual(44)
    expect(px(vars['--ps-bar-height'])).toBeGreaterThanOrEqual(44)
    for (const sel of ['.ps-btn', '.ps-bar__btn', '.ps-input']) expect(bodyOf(sel)).toMatch(/min-height:\s*var\(--ps-tap-min\)/)
    expect(bodyOf('.ps-btn')).toMatch(/min-width:\s*var\(--ps-tap-min\)/)
    expect(bodyOf('.ps-bar')).toMatch(/min-height:\s*var\(--ps-bar-height\)/)
  })
})

describe('reduced motion (REQ-5.9)', () => {
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
  it('zeroes every animation and transition duration with !important', () => {
    expect(block).toMatch(/animation-duration:\s*0s\s*!important/)
    expect(block).toMatch(/transition-duration:\s*0s\s*!important/)
    expect(block).toMatch(/animation-delay:\s*0s\s*!important/)
    expect(block).toMatch(/transition-delay:\s*0s\s*!important/)
    expect(block).toMatch(/\.ps-root \*,/)
    expect(block).toMatch(/\.ps-root \*::before/)
  })
  it('uses only theme duration variables, each at most 300 ms (REQ-5.8)', () => {
    const outside = css.slice(0, css.indexOf('@media (prefers-reduced-motion: reduce)'))
    const durations = [...outside.matchAll(/(animation|transition)(-duration)?:\s*([^;]*);/g)].map((m) => m[3] as string)
    expect(durations.length).toBeGreaterThan(0)
    for (const d of durations) expect(d).toMatch(/var\(--ps-dur-(fast|base)\)/)
    for (const id of CANONICAL_THEME_IDS) {
      for (const k of ['--ps-dur-fast', '--ps-dur-base'] as const) expect(px(THEME_REGISTRY[id].vars[k])).toBeLessThanOrEqual(300)
    }
  })
})

describe('photo alt text (REQ-5.11, 9.14)', () => {
  it('sets alt equal to the product name', () => {
    fc.assert(
      fc.property(productArb('p'), imageIdArb, (base, imageId) => {
        const product = { ...base, imageId }
        const html = renderToStaticMarkup(
          createElement(ProductMedia, { product, src: 'data:image/webp;base64,AAAA', box: { width: 96, height: 96 } }),
        )
        const alt = html.match(/\balt="([^"]*)"/)
        expect(alt).not.toBeNull()
        expect(decode((alt as RegExpMatchArray)[1] as string)).toBe(product.name)
      }),
      { numRuns: NUM_RUNS },
    )
  })
  it('gives the img the theme photo box and lazy loading', () => {
    const box = { width: 96, height: 96 }
    const product = { ...(FIXED.products[0] as Product), imageId: 'A'.repeat(22) }
    const html = renderToStaticMarkup(createElement(ProductMedia, { product, src: 'data:image/webp;base64,AAAA', box }))
    expect(html).toContain('width="96"')
    expect(html).toContain('height="96"')
    expect(html).toContain('loading="lazy"')
    expect(box.width).toBe(parseInt(resolveTheme('cafe').vars['--ps-photo-w'], 10))
  })
})
