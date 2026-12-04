import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { PhotoPipelineResult } from '../photos/pipeline'
import { StackSchema } from '../schema/stack'
import cafe from '../stacks/cafe.json'
import { buildStorefrontPatch, draftToStorefront, storefrontToDraft } from '../storefront/shopEditor'
import { PHOTO_MESSAGES, PhotoField, attachPhoto } from './PhotoField'
import { ShopEditor } from './ShopEditor'
import { draftToPreviewStorefront } from './ThemePreview'

afterEach(() => vi.restoreAllMocks())

let n = 0
const freshDb = () => new PocketStacksDB(`photofield-${n++}-${Math.random()}`)
const file = () => new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg' })
const okResult = (): PhotoPipelineResult => ({
  ok: true,
  blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }),
  width: 10,
  height: 10,
  mimeType: 'image/webp',
})
const ID = 'A'.repeat(22)
const render = (props: Partial<Parameters<typeof PhotoField>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(PhotoField, { db: freshDb(), stackId: 's', productName: 'Tea', imageId: undefined, onChange: () => {}, ...props }),
  )

describe('PhotoField render', () => {
  it('shows Take and Choose at 44px and no Remove or thumbnail without a photo', () => {
    const html = render()
    expect(html).toContain('Take photo')
    expect(html).toContain('Choose photo')
    expect(html).not.toContain('Remove photo')
    expect(html).not.toContain('<img')
    expect(html.match(/min-height:44px/g)).toHaveLength(2)
    expect(html.match(/min-width:44px/g)).toHaveLength(2)
  })

  it('shows a thumbnail and Remove photo when a photo is set', () => {
    const html = render({ imageId: ID, photoUrl: 'blob:x/1' })
    expect(html).toContain('src="blob:x/1"')
    expect(html).toContain('Remove photo')
    expect(html.match(/min-height:44px/g)).toHaveLength(3)
  })

  it('is used in every product row of the shop editor', () => {
    const stack = StackSchema.parse(cafe)
    const html = renderToStaticMarkup(
      createElement(ShopEditor, { stack, stackId: 'x', db: freshDb(), onSaved: () => {}, onClose: () => {} }),
    )
    expect(html.match(/data-photo-field/g)).toHaveLength(stack.storefront!.products.length + 1) // one per product row plus the cover
  })
})

describe('attachPhoto', () => {
  it('stores the picture and returns an image id, with no network call', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const db = freshDb()
    const r = await attachPhoto(db, 's', file(), async () => okResult())
    vi.unstubAllGlobals()
    expect(r.ok).toBe(true)
    if (r.ok) expect(await db.images.get(r.imageId)).toBeDefined()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([
    ['not_an_image', PHOTO_MESSAGES.not_an_image],
    ['too_large_source', PHOTO_MESSAGES.too_large_source],
    ['could_not_fit', PHOTO_MESSAGES.could_not_fit],
  ] as const)('shows a short message for %s and stores nothing', async (error, message) => {
    const db = freshDb()
    const r = await attachPhoto(db, 's', file(), async () => ({ ok: false, error }))
    expect(r).toEqual({ ok: false, message })
    expect(await db.images.count()).toBe(0)
  })

  it('shows the storage-full message when IndexedDB rejects with a quota error', async () => {
    const db = freshDb()
    const err = Object.assign(new Error('full'), { name: 'QuotaExceededError' })
    vi.spyOn(db.images, 'add').mockRejectedValue(err)
    const r = await attachPhoto(db, 's', file(), async () => okResult())
    expect(r).toEqual({ ok: false, message: PHOTO_MESSAGES.storage_full })
  })
})

describe('draft handling', () => {
  const stack = StackSchema.parse(cafe)
  const sf = { ...stack.storefront!, whatsapp: '919876543210' }

  it('carries imageId through draft, save and preview', () => {
    const first = { ...sf.products[0]!, imageId: ID }
    const withPhoto = { ...sf, products: [first, ...sf.products.slice(1)] }
    const draft = storefrontToDraft(withPhoto)
    expect(draft.products[0]!.imageId).toBe(ID)
    const saved = draftToStorefront(draft)
    expect(saved.ok && saved.storefront.products[0]!.imageId).toBe(ID)
    expect(draftToPreviewStorefront(draft).products[0]!.imageId).toBe(ID)
  })

  it('removing the photo clears only imageId, and a photo-free draft saves', () => {
    const draft = storefrontToDraft({ ...sf, products: [{ ...sf.products[0]!, imageId: ID }] })
    const { imageId: _removed, ...rest } = draft.products[0]!
    const cleared = draftToStorefront({ ...draft, products: [rest] })
    expect(cleared.ok).toBe(true)
    if (!cleared.ok) return
    const p = cleared.storefront.products[0]!
    expect(p.imageId).toBeUndefined()
    expect(p.name).toBe(sf.products[0]!.name)
    expect(p.priceMinorUnits).toBe(sf.products[0]!.priceMinorUnits)
    const plain = draftToStorefront(storefrontToDraft(sf))
    expect(plain.ok).toBe(true)
    if (plain.ok) expect(buildStorefrontPatch(sf, plain.storefront)).toBeUndefined()
  })
})
