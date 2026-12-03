// Unit tests for pure client-side modules of the live storefront.
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportBackup, importBackup } from '../data/backup'
import { PocketStacksDB, type RecordRow } from '../data/db'
import { StackSchema, type Stack } from '../schema/stack'
import { buildShareUrl } from '../share/stackShare'
import { decode } from '../share/codec'
import { SlugSchema } from './api/contract'
import { addToCart, cartDisplayTotal, cartItemCount, setQuantity } from './customerPage/cart'
import { validateCheckoutForm } from './customerPage/checkoutForm'
import { isValidSlugFormat } from './customerPage/slug'
import { buildReminderLink, computeDashboardFigures } from './homeDashboard'
import { ORDERS_COLLECTION, ORDERS_COLLECTION_FIELDS, ensureOrdersCollection } from './orderImporter'
import { POLL_INTERVAL_HIDDEN_MAX_MS, POLL_INTERVAL_VISIBLE_MS, nextPollDelayMs } from './ordersPoller'
import { MemoryAdapter } from './server/memoryAdapter'
import { createStorefrontService } from './server/service'
import {
  NoAvailableProductsError,
  buildPublishSummary,
  confirmPublish,
  hasNoAvailableProducts,
} from './publisher'
import { savePublication } from './publicationStore'
import { FALLBACK_THEME_ID, THEME_REGISTRY, THEME_VAR_NAMES, resolveTheme } from './theme/themes'

const product = (id: string, available = true, price = 500) => ({
  id, name: id, description: '', priceMinorUnits: price, category: 'c', available,
})
const sf = (products = [product('a'), product('b', false)]) => ({
  shopName: 'Shop', themeId: 'default', currency: 'INR', whatsapp: '911234567890', products,
})

describe('publish summary (REQ-2.1, 2.12)', () => {
  it('shows shop details and both notices, and copies products', () => {
    const s = buildPublishSummary(sf())
    expect(s.shopName).toBe('Shop')
    expect(s.products).toHaveLength(2)
    expect(s.localRecordsNotice).toMatch(/not published/i)
    expect(s.whatsappNotice).toMatch(/visible/i)
  })
  it('detects no available products and refuses before any request', async () => {
    expect(hasNoAvailableProducts(sf([product('a', false)]))).toBe(true)
    expect(hasNoAvailableProducts(sf())).toBe(false)
    const stack = { storefront: sf([product('a', false)]) } as unknown as Stack
    await expect(confirmPublish(stack, {} as never, 'id')).rejects.toBeInstanceOf(NoAvailableProductsError)
  })
})

describe('cart (REQ-4.6)', () => {
  const store = sf()
  it('adds available, ignores unavailable, caps at 99, removes at zero', () => {
    let cart = addToCart([], store.products[0])
    cart = addToCart(cart, store.products[0])
    expect(cart).toEqual([{ productId: 'a', quantity: 2 }])
    expect(addToCart(cart, store.products[1])).toBe(cart)
    expect(setQuantity(cart, 'a', 500)[0].quantity).toBe(99)
    expect(setQuantity(cart, 'a', 0)).toEqual([])
    expect(cartItemCount(cart)).toBe(2)
    expect(cartDisplayTotal(cart, StackSchemaStore(store))).toBe(1000)
  })
})
function StackSchemaStore(s: ReturnType<typeof sf>) {
  return s
}

describe('checkout validation (REQ-4.8)', () => {
  const cart = [{ productId: 'a', quantity: 1 }]
  const form = { name: 'Asha', phone: '+91 98765 43210', address: '', note: '' }
  it('accepts a valid form', () => expect(validateCheckoutForm(form, cart)).toBeNull())
  it('flags name, phone and empty cart', () => {
    const e = validateCheckoutForm({ ...form, name: ' ', phone: 'abc' }, [])
    expect(Object.keys(e ?? {}).sort()).toEqual(['cart', 'name', 'phone'])
  })
  it('flags long address and note', () => {
    const e = validateCheckoutForm({ ...form, address: 'x'.repeat(501), note: 'x'.repeat(501) }, cart)
    expect(e).toHaveProperty('address')
    expect(e).toHaveProperty('note')
  })
})

describe('slug format (REQ-10.9)', () => {
  it('accepts published slugs and rejects others', async () => {
    const svc = createStorefrontService(new MemoryAdapter())
    const res = await svc.publish({ storefront: sf() }, '1.1.1.1')
    expect(isValidSlugFormat((res.body as { slug: string }).slug)).toBe(true)
    for (const bad of ['', 'Shop-abcdef', 'abc', 'shop_abcdef', 'a'.repeat(90) + '-abcdef', null, undefined]) {
      expect(isValidSlugFormat(bad)).toBe(false)
    }
    expect(SlugSchema.safeParse('tea-shop-ab12cd').success).toBe(true)
  })
})

describe('nextPollDelayMs (REQ-6.11, 6.12)', () => {
  it('is 5 s visible, doubles when hidden or failing up to 5 min, pauses offline', () => {
    const base = { visible: true, online: true, consecutiveFailures: 0, currentDelayMs: POLL_INTERVAL_VISIBLE_MS }
    expect(nextPollDelayMs(base)).toBe(5000)
    expect(nextPollDelayMs({ ...base, visible: false })).toBe(10_000)
    expect(nextPollDelayMs({ ...base, consecutiveFailures: 2, currentDelayMs: 20_000 })).toBe(40_000)
    expect(nextPollDelayMs({ ...base, visible: false, currentDelayMs: 250_000 })).toBe(POLL_INTERVAL_HIDDEN_MAX_MS)
    expect(nextPollDelayMs({ ...base, online: false })).toBe(Infinity)
  })
})

describe('ensureOrdersCollection (REQ-7.8)', () => {
  const stack = { version: 3, collections: {} } as unknown as Stack
  it('creates the collection and bumps the version once', () => {
    const r = ensureOrdersCollection(stack)
    expect(r.changed).toBe(true)
    expect(r.stack.version).toBe(4)
    expect(r.stack.collections[ORDERS_COLLECTION].fields).toEqual(ORDERS_COLLECTION_FIELDS)
    expect(stack.version).toBe(3)
  })
  it('is a no-op when complete and adds missing fields otherwise', () => {
    const full = ensureOrdersCollection(stack).stack
    const again = ensureOrdersCollection(full)
    expect(again.changed).toBe(false)
    expect(again.stack).toBe(full)
    const partial = structuredClone(full)
    partial.collections[ORDERS_COLLECTION].fields = partial.collections[ORDERS_COLLECTION].fields.slice(0, 3)
    const fixed = ensureOrdersCollection(partial)
    expect(fixed.changed).toBe(true)
    expect(fixed.stack.version).toBe(partial.version + 1)
  })
  it('throws when 10 collections already exist', () => {
    const collections = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`c${i}`, { fields: [] }]))
    expect(() => ensureOrdersCollection({ version: 1, collections } as unknown as Stack)).toThrow()
  })
})

describe('dashboard figures and reminder links (REQ-8.2, 8.3, 8.7)', () => {
  const rec = (data: Record<string, unknown>) => ({ id: 'x', stackId: 's', collectionName: 'orders', data }) as unknown as RecordRow
  it('computes counts and sums, skipping cancelled', () => {
    const f = computeDashboardFigures(
      [
        rec({ status: 'new', total: 100, date: '2024-05-01', paid: false }),
        rec({ status: 'accepted', total: 250, date: '2024-05-01', paid: true }),
        rec({ status: 'new', total: 999, date: '2024-05-01', paid: false, cancelled: true }),
        rec({ total: 40, date: '2024-04-30' }),
      ],
      '2024-05-01',
    )
    expect(f).toEqual({ newOrderCount: 1, todaysSalesMinorUnits: 350, unpaidTotalMinorUnits: 100 })
  })
  it('builds a wa.me link with or without a phone', () => {
    const withPhone = buildReminderLink(rec({ customerName: 'Asha', phone: '+91 98765-43210', total: 1250 }))
    expect(withPhone.startsWith('https://wa.me/919876543210?text=')).toBe(true)
    expect(decodeURIComponent(withPhone)).toContain('Asha')
    expect(decodeURIComponent(withPhone)).toContain('12.50')
    expect(buildReminderLink(rec({ total: 100 })).startsWith('https://wa.me/?text=')).toBe(true)
  })
})

describe('themes (REQ-13.8, 13.10)', () => {
  it('falls back to the default for unknown ids', () => {
    for (const id of ['nope', '', '__proto__', 'constructor']) expect(resolveTheme(id)).toBe(THEME_REGISTRY[FALLBACK_THEME_ID])
  })
  it('every theme defines every variable', () => {
    for (const { vars } of Object.values(THEME_REGISTRY)) {
      for (const name of THEME_VAR_NAMES) expect(vars[name]).toBeTruthy()
    }
  })
})

describe('share link, fork and backup keep tokens out (REQ-3.8 to 3.10, 3.14, 3.15)', () => {
  const slug = 'tea-shop-ab12cd'
  const token = 'T'.repeat(43)
  const stack = {
    schemaVersion: 1, name: 'Tea', version: 1, collections: {}, cards: [], questions: [], settings: {},
    storefront: sf(), slug, ownerToken: token,
  } as unknown as Stack

  it('share link payload has neither slug nor owner token, and its fork neither', async () => {
    const res = await buildShareUrl(stack, 'https://app.example/')
    expect(res.kind).toBe('url')
    if (res.kind !== 'url') return
    expect(res.url).not.toContain(slug)
    expect(res.url).not.toContain(token)
    const decoded = await decode(res.url.split('#')[1])
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.value).not.toContain(slug)
    expect(decoded.value).not.toContain(token)
    const fork = JSON.stringify({ ...JSON.parse(decoded.value), forkedFrom: { name: 'Tea', version: 1 } })
    expect(fork).not.toContain(slug)
    expect(fork).not.toContain(token)
  })

  describe('backup', () => {
    afterEach(() => vi.unstubAllGlobals())
    async function exportJson(db: PocketStacksDB, includeOwnerTokens?: boolean): Promise<string> {
      let blob: Blob | undefined
      vi.stubGlobal('document', {
        createElement: () => ({ click() {}, style: {} }),
        body: { appendChild() {}, removeChild() {} },
      })
      vi.stubGlobal('window', { location: { reload() {} } })
      URL.createObjectURL = (b: Blob | MediaSource) => {
        blob = b as Blob
        return 'blob:x'
      }
      URL.revokeObjectURL = () => {}
      await exportBackup(db, { includeOwnerTokens })
      return blob!.text()
    }
    it('excludes the token until confirmed, and validates it on restore', async () => {
      const db = new PocketStacksDB(`t-${Math.random()}`)
      await savePublication(db, { stackId: 'st', slug, ownerToken: token, publishedAt: '2024-01-01' })
      const without = await exportJson(db)
      expect(without).not.toContain(token)
      const withToken = await exportJson(db, true)
      expect(withToken).toContain(token)

      vi.stubGlobal('window', { location: { reload() {} } })
      const target = new PocketStacksDB(`t-${Math.random()}`)
      await importBackup(new File([withToken], 'b.json'), target)
      expect((await target.publications.get('st'))?.ownerToken).toBe(token)

      const bad = JSON.parse(withToken)
      bad.publications = [{ stackId: 'st', slug: '', ownerToken: token, publishedAt: 'x' }]
      await expect(importBackup(new File([JSON.stringify(bad)], 'b.json'), target)).rejects.toThrow()
      expect((await target.publications.get('st'))?.ownerToken).toBe(token)
    })
  })
})

// Keeps the StackSchema import used for typing sanity of the sample above.
void StackSchema
