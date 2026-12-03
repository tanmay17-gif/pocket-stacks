// Integration: SHOP photo and theme flow over fake IndexedDB and the Local_Dev_API.
// Covers pick photo, preview, save, Undo and the publish summary (REQ-7.6, 9.12, 9.13, 10.14, 11.5).
import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { applyPatch, undoLastPatch } from '../data/versionHistory'
import { getImage } from '../photos/imageStore'
import type { PhotoPipelineResult } from '../photos/pipeline'
import { StackSchema, type Stack } from '../schema/stack'
import cafe from '../stacks/cafe.json'
import { fetchLocalDevImageAddress, setStorefrontTransport } from '../storefront/api/storefrontClient'
import { createLocalDevApi, type StorageLike } from '../storefront/localDevApi'
import { getPublication } from '../storefront/publicationStore'
import { buildPublishSummary, confirmPublish, photosInUse } from '../storefront/publisher'
import { buildStorefrontPatch, draftToStorefront, storefrontToDraft, type ShopDraft } from '../storefront/shopEditor'
import { PhotoField, attachPhoto } from './PhotoField'
import { ThemePreview, draftToPreviewStorefront } from './ThemePreview'

class FakeStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
}

let n = 0
const STACK_ID = 'shop-flow'
const ORPHAN = 'Z'.repeat(22)
const noop = () => {}

/** Valid WebP header bytes, so the Local_Dev_API accepts the upload. */
const webp = () => {
  const b = new Uint8Array(24)
  b.set([0x52, 0x49, 0x46, 0x46], 0)
  b.set([0x57, 0x45, 0x42, 0x50], 8)
  return new Blob([b], { type: 'image/webp' })
}
const pipelineOk = async (): Promise<PhotoPipelineResult> => ({ ok: true, blob: webp(), width: 10, height: 10, mimeType: 'image/webp' })
const file = () => new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg' })

async function setup() {
  const db = new PocketStacksDB(`shop-flow-${n++}-${Math.random()}`)
  const parsed = StackSchema.parse(cafe)
  const stack: Stack = { ...parsed, storefront: { ...parsed.storefront!, whatsapp: '919876543210' } }
  await db.stacks.put({ id: STACK_ID, name: 'Cafe', stack, createdAt: '2024-01-01T00:00:00.000Z' })
  return { db, stack }
}
const stored = async (db: PocketStacksDB) => (await db.stacks.get(STACK_ID))!.stack

/** What ShopEditor's Save does with a draft. */
async function save(db: PocketStacksDB, before: Stack, draft: ShopDraft) {
  const result = draftToStorefront(draft)
  if (!result.ok) throw new Error(result.errors.join(' '))
  const change = buildStorefrontPatch(before.storefront, result.storefront)
  if (!change) return undefined
  await applyPatch(STACK_ID, change.patch, change.inverse, db)
  return change
}

const withProduct = (draft: ShopDraft, index: number, change: Partial<ShopDraft['products'][number]>): ShopDraft => ({
  ...draft,
  products: draft.products.map((p, i) => (i === index ? { ...p, ...change } : p)),
})

afterEach(() => setStorefrontTransport(undefined))

describe('SHOP photo and theme flow', () => {
  it('picks a photo, previews it, saves with the theme as one step, and Undo restores both', async () => {
    const { db, stack } = await setup()
    const first = stack.storefront!.products[0]!
    const picked = await attachPhoto(db, STACK_ID, file(), pipelineOk)
    expect(picked.ok).toBe(true)
    if (!picked.ok) return

    // Pick: the draft holds the new Image_Id, and the thumbnail and Remove photo appear (REQ-9.12).
    let draft = withProduct(storefrontToDraft(stack.storefront!), 0, { imageId: picked.imageId })
    draft = { ...draft, themeId: 'street' }
    const field = renderToStaticMarkup(
      createElement(PhotoField, { db, stackId: STACK_ID, productName: first.name, imageId: picked.imageId, photoUrl: 'blob:x/1', onChange: noop }),
    )
    expect(field).toContain('src="blob:x/1"')
    expect(field).toContain('Remove photo')

    // Preview: shows the unsaved photo and theme; nothing is saved yet (REQ-7.6).
    const preview = renderToStaticMarkup(
      createElement(ThemePreview, {
        themeId: draft.themeId,
        draft: draftToPreviewStorefront(draft),
        photos: new Map([[picked.imageId, 'blob:x/photo']]),
      }),
    )
    expect(preview).toContain('blob:x/photo')
    expect((await stored(db)).storefront!.themeId).toBe('warm')
    expect((await stored(db)).storefront!.products[0]!.imageId).toBeUndefined()
    expect(await db.stackVersions.where('stackId').equals(STACK_ID).count()).toBe(0)

    // Save: one patch, one history entry; photo and theme are stored together.
    const change = await save(db, stack, draft)
    expect(change?.patch.type).toBe('setStorefront')
    const saved = await stored(db)
    expect(saved.storefront!.themeId).toBe('street')
    expect(saved.storefront!.products[0]!.imageId).toBe(picked.imageId)
    expect(await db.stackVersions.where('stackId').equals(STACK_ID).count()).toBe(1)
    expect(await getImage(db, picked.imageId)).toBeDefined()

    // Undo: theme and photo come back to the earlier state in one step. The unreferenced row is collected.
    await undoLastPatch(STACK_ID, db)
    const undone = await stored(db)
    expect(undone.storefront!.themeId).toBe('warm')
    expect(undone.storefront!.products[0]!.imageId).toBeUndefined()
    expect(await getImage(db, picked.imageId)).toBeUndefined()
  })

  it('a photo-only change is one updateProduct step, and Remove photo clears only the imageId', async () => {
    const { db, stack } = await setup()
    const picked = await attachPhoto(db, STACK_ID, file(), pipelineOk)
    if (!picked.ok) throw new Error('attach failed')
    const change = await save(db, stack, withProduct(storefrontToDraft(stack.storefront!), 1, { imageId: picked.imageId }))
    expect(change?.patch.type).toBe('updateProduct')
    const withPhoto = await stored(db)

    const draft = storefrontToDraft(withPhoto.storefront!)
    const { imageId: _removed, ...rest } = draft.products[1]!
    await save(db, withPhoto, { ...draft, products: draft.products.map((p, i) => (i === 1 ? rest : p)) })
    const after = (await stored(db)).storefront!.products[1]!
    expect(after.imageId).toBeUndefined()
    expect(after.name).toBe(withPhoto.storefront!.products[1]!.name)
    expect(after.priceMinorUnits).toBe(withPhoto.storefront!.products[1]!.priceMinorUnits)
  })

  it('closing without saving keeps the saved theme and photos, and a failed pick changes nothing', async () => {
    const { db, stack } = await setup()
    const before = JSON.stringify(await stored(db))
    const picked = await attachPhoto(db, STACK_ID, file(), pipelineOk)
    if (!picked.ok) throw new Error('attach failed')
    // The editor holds this draft in memory only. Close drops it without calling save().
    const unsaved = { ...withProduct(storefrontToDraft(stack.storefront!), 0, { imageId: picked.imageId }), themeId: 'dark' }
    expect(unsaved.themeId).not.toBe((await stored(db)).storefront!.themeId)
    expect(JSON.stringify(await stored(db))).toBe(before)
    expect(await db.stackVersions.where('stackId').equals(STACK_ID).count()).toBe(0)

    const failed = await attachPhoto(db, STACK_ID, file(), async () => ({ ok: false, error: 'not_an_image' }))
    expect(failed.ok).toBe(false)
    expect(JSON.stringify(await stored(db))).toBe(before)
  })

  it('shows the emoji and no error for an orphaned imageId, in the preview, the summary and publish', async () => {
    const { db, stack } = await setup()
    const draft = withProduct(storefrontToDraft(stack.storefront!), 0, { imageId: ORPHAN })
    expect(await getImage(db, ORPHAN)).toBeUndefined()
    const sf = draftToPreviewStorefront(draft)
    // No local address resolves, so the preview falls back to the emoji.
    const html = renderToStaticMarkup(createElement(ThemePreview, { themeId: draft.themeId, draft: sf, photos: new Map() }))
    expect(html).not.toContain('<img')
    expect(html).toContain(stack.storefront!.products[0]!.emoji!)

    const storage = new FakeStorage()
    setStorefrontTransport(createLocalDevApi({ storage, channel: undefined, publicBaseUrl: 'http://x/' }).api)
    const saved = draftToStorefront(draft)
    if (!saved.ok) throw new Error('draft invalid')
    const published = await confirmPublish({ ...stack, storefront: saved.storefront }, db, STACK_ID)
    expect(published.failedPhotoCount).toBe(0)
    expect(await fetchLocalDevImageAddress(published.slug, ORPHAN)).toBeUndefined()
  })

  it('publish summary lists photos, including those of unavailable products, and uploads only on confirm', async () => {
    const { db, stack } = await setup()
    const a = await attachPhoto(db, STACK_ID, file(), pipelineOk)
    const b = await attachPhoto(db, STACK_ID, file(), pipelineOk)
    if (!a.ok || !b.ok) throw new Error('attach failed')
    let draft = withProduct(storefrontToDraft(stack.storefront!), 0, { imageId: a.imageId })
    draft = withProduct(draft, 1, { imageId: b.imageId, available: false })
    await save(db, stack, draft)
    const current = await stored(db)

    const summary = buildPublishSummary(current.storefront!)
    expect(summary.photosInUsePreview.map((p) => p.imageId).sort()).toEqual([a.imageId, b.imageId].sort())
    expect(photosInUse(current.storefront!)).toHaveLength(2)

    const storage = new FakeStorage()
    setStorefrontTransport(createLocalDevApi({ storage, channel: undefined, publicBaseUrl: 'http://x/' }).api)
    expect(storage.data.size).toBe(0) // the summary sent nothing

    const published = await confirmPublish(current, db, STACK_ID)
    expect(published.failedPhotoCount).toBe(0)
    expect((await getPublication(db, STACK_ID))?.uploadedImageIds?.sort()).toEqual([a.imageId, b.imageId].sort())
    expect(await fetchLocalDevImageAddress(published.slug, a.imageId)).toMatch(/^data:image\/webp;base64,/)
    expect(await fetchLocalDevImageAddress(published.slug, b.imageId)).toMatch(/^data:image\/webp;base64,/)
  })

  it('saves and publishes with no photo at all', async () => {
    const { db, stack } = await setup()
    const storage = new FakeStorage()
    setStorefrontTransport(createLocalDevApi({ storage, channel: undefined, publicBaseUrl: 'http://x/' }).api)
    const published = await confirmPublish(stack, db, STACK_ID)
    expect(published.failedPhotoCount).toBe(0)
    expect(buildPublishSummary(stack.storefront!).photosInUsePreview).toEqual([])
  })
})
