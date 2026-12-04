import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { CAFE_STARTER_ID, seedStarters } from '../data/seed'
import { getStack, deleteStack } from '../data/repositories/stacksRepo'
import { applyPatch, undoLastPatch } from '../data/versionHistory'
import { StackSchema } from '../schema/stack'
import cafe from '../stacks/cafe.json'
import {
  buildStorefrontPatch,
  defaultStorefront,
  draftToStorefront,
  formatPriceInput,
  newProductId,
  parsePrice,
  storefrontToDraft,
} from './shopEditor'

const stack = StackSchema.parse(cafe)
const sf = stack.storefront!
let n = 0
const freshDb = () => new PocketStacksDB(`shop-editor-${n++}`)

describe('price text', () => {
  it('parses to integer minor units without floats', () => {
    expect(parsePrice('120', 2)).toBe(12000)
    expect(parsePrice('120.5', 2)).toBe(12050)
    expect(parsePrice('0.07', 2)).toBe(7)
    expect(parsePrice('1,200.00', 2)).toBe(120000)
    expect(parsePrice('500', 0)).toBe(500)
  })
  it('rejects bad input', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e3', '.', '12.5.1']) expect(parsePrice(bad, 2)).toBeUndefined()
    expect(parsePrice('1.5', 0)).toBeUndefined()
  })
  it('round-trips with formatPriceInput', () => {
    for (const minor of [0, 5, 99, 100, 12050, 1999999]) expect(parsePrice(formatPriceInput(minor, 2), 2)).toBe(minor)
    expect(formatPriceInput(5, 2)).toBe('0.05')
  })
})

describe('draft validation', () => {
  it('turns the starter shop into a draft and back unchanged (with a number added)', () => {
    const draft = storefrontToDraft(sf)
    draft.whatsapp = '+91 98765-43210'
    const r = draftToStorefront(draft)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.storefront).toEqual({ ...sf, whatsapp: '919876543210' })
  })
  it('explains what is wrong in plain words', () => {
    const draft = storefrontToDraft(defaultStorefront(stack))
    draft.shopName = ' '
    draft.products.push({ id: 'x', name: '', description: '', price: 'free', category: '', emoji: '', available: true })
    const r = draftToStorefront(draft)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/name.*add a name.*category.*price/s)
  })
  it('accepts an empty WhatsApp number and still rejects a malformed one', () => {
    const draft = storefrontToDraft(sf)
    draft.whatsapp = '  '
    const empty = draftToStorefront(draft)
    expect(empty.ok).toBe(true)
    if (empty.ok) expect(empty.storefront.whatsapp).toBe('')
    draft.whatsapp = '12345'
    const bad = draftToStorefront(draft)
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors.join(' ')).toMatch(/WhatsApp/)
  })
  it('rejects an unknown theme and more than 50 products', () => {
    const draft = storefrontToDraft(sf)
    draft.whatsapp = '919876543210'
    draft.themeId = '__proto__'
    expect(draftToStorefront(draft).ok).toBe(false)
    draft.themeId = 'dark'
    draft.products = Array.from({ length: 51 }, (_, i) => ({
      id: `p${i}`, name: `P${i}`, description: '', price: '1', category: 'c', emoji: '', available: true,
    }))
    expect(draftToStorefront(draft).ok).toBe(false)
  })
  it('makes unique product ids', () => {
    expect(newProductId([{ id: 'a' }])).not.toBe('a')
  })
})

describe('cover photo', () => {
  const COVER = 'C'.repeat(22)
  it('carries coverImageId through the draft and back', () => {
    const draft = storefrontToDraft({ ...sf, coverImageId: COVER })
    draft.whatsapp = '919876543210'
    expect(draft.coverImageId).toBe(COVER)
    const r = draftToStorefront(draft)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.storefront.coverImageId).toBe(COVER)
  })
  it('leaves the cover unchanged when other fields are edited', () => {
    const draft = storefrontToDraft({ ...sf, coverImageId: COVER })
    draft.whatsapp = '919876543210'
    draft.shopName = 'Renamed'
    draft.products[0]!.name = 'Edited'
    const r = draftToStorefront(draft)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.storefront.coverImageId).toBe(COVER)
  })
  it('has no cover when none is set', () => {
    const r = draftToStorefront(storefrontToDraft(sf))
    if (r.ok) expect('coverImageId' in r.storefront).toBe(false)
  })
})
describe('storefront patches', () => {
  it('returns nothing when unchanged', () => {
    expect(buildStorefrontPatch(sf, structuredClone(sf))).toBeUndefined()
  })
  it('uses updateProduct for one edited product and setStorefront otherwise', () => {
    const edited = structuredClone(sf)
    edited.products[0]!.priceMinorUnits = 9000
    expect(buildStorefrontPatch(sf, edited)?.patch.type).toBe('updateProduct')
    const added = structuredClone(sf)
    added.products.pop()
    expect(buildStorefrontPatch(sf, added)?.patch.type).toBe('setStorefront')
    const renamed = { ...structuredClone(sf), shopName: 'New' }
    expect(buildStorefrontPatch(sf, renamed)?.patch.type).toBe('setStorefront')
  })
  it('saves through applyPatch and Undo restores each case', async () => {
    const db = freshDb()
    await seedStarters(db)
    const before = (await getStack(db, CAFE_STARTER_ID))!.stack
    const cases = [
      (s: typeof sf) => { s.products[1]!.name = 'Latte' }, // updateProduct
      (s: typeof sf) => { s.products.splice(2, 1) }, // delete
      (s: typeof sf) => { s.products.push({ id: 'new', name: 'Juice', description: '', priceMinorUnits: 5000, category: 'Cold', available: true }) }, // add
      (s: typeof sf) => { s.tagline = 'Hello'; s.themeId = 'dark' }, // details
    ]
    for (const change of cases) {
      const next = structuredClone(before.storefront!)
      change(next)
      const p = buildStorefrontPatch(before.storefront, next)!
      await applyPatch(CAFE_STARTER_ID, p.patch, p.inverse, db)
      expect((await getStack(db, CAFE_STARTER_ID))!.stack.storefront).toEqual(next)
      await undoLastPatch(CAFE_STARTER_ID, db)
      expect((await getStack(db, CAFE_STARTER_ID))!.stack).toEqual(before)
    }
  })
  it('creates a first storefront and Undo removes it', async () => {
    const db = freshDb()
    await seedStarters(db)
    const tailor = (await db.stacks.get('starter-tailor-tracker'))!
    expect(tailor.stack.storefront).toBeUndefined()
    const next = defaultStorefront(tailor.stack)
    next.whatsapp = '919876543210'
    next.products.push({ id: 'p1', name: 'Shirt', description: '', priceMinorUnits: 50000, category: 'Wear', available: true })
    const p = buildStorefrontPatch(undefined, next)!
    await applyPatch(tailor.id, p.patch, p.inverse, db)
    expect((await getStack(db, tailor.id))!.stack.storefront).toEqual(next)
    await undoLastPatch(tailor.id, db)
    expect((await getStack(db, tailor.id))!.stack.storefront).toBeUndefined()
  })
})

describe('starter seeding', () => {
  it('seeds the café with a filled storefront on first launch', async () => {
    const db = freshDb()
    await seedStarters(db)
    const row = await getStack(db, CAFE_STARTER_ID)
    expect(row?.stack.storefront?.products.length).toBeGreaterThanOrEqual(6)
    expect(row?.stack.storefront?.products.some((p) => p.available)).toBe(true)
  })
  it('adds the café for an existing user once, and keeps their stacks', async () => {
    const db = freshDb()
    await db.stacks.put({ id: 'mine', name: 'Mine', stack: { ...stack, name: 'Mine' }, createdAt: new Date().toISOString() })
    await seedStarters(db)
    expect(await getStack(db, CAFE_STARTER_ID)).toBeDefined()
    expect(await getStack(db, 'mine')).toBeDefined()
    expect(await getStack(db, 'starter-tailor-tracker')).toBeUndefined()
    await deleteStack(db, CAFE_STARTER_ID)
    await seedStarters(db)
    expect(await getStack(db, CAFE_STARTER_ID)).toBeUndefined()
  })
  it('is safe to run twice', async () => {
    const db = freshDb()
    await seedStarters(db)
    await seedStarters(db)
    expect(await db.stacks.count()).toBe(2)
  })
})
