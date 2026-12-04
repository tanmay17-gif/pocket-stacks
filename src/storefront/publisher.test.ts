import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { Stack, Storefront } from '../schema/stack'
import { setStorefrontTransport, type ApiRequest, type ApiResponse } from './api/storefrontClient'
import { getPublication } from './publicationStore'
import {
  buildPublishSummary,
  confirmPublish,
  confirmUnpublish,
  confirmUpdate,
  photosInUse,
  uploadPhotosInUse,
} from './publisher'

let n = 0
const freshDb = () => new PocketStacksDB(`pub-test-${n++}-${Math.random()}`)
const id = (c: string) => c.repeat(22)
const A = id('A')
const B = id('B')
const C = id('C')
const SLUG = 'shop-abc123'
const TOKEN = 'T'.repeat(43)

const product = (pid: string, imageId?: string, available = true) => ({
  id: pid, name: `Name ${pid}`, description: '', priceMinorUnits: 100, category: 'c', available,
  ...(imageId ? { imageId } : {}),
})
const sf = (products: ReturnType<typeof product>[]): Storefront =>
  ({ shopName: 'S', themeId: 'classic', currency: 'INR', whatsapp: '911234567890', products }) as Storefront
const withCover = (s: Storefront, coverImageId: string): Storefront => ({ ...s, coverImageId })
const stackOf = (storefront: Storefront) => ({ storefront }) as unknown as Stack

async function addImage(db: PocketStacksDB, imageId: string, mimeType = 'image/webp') {
  await db.images.add({
    id: imageId, stackId: 's1', blob: new Blob([new Uint8Array([1, 2, 3])], { type: mimeType }),
    mimeType, width: 1, height: 1, byteSize: 3, createdAt: '2024-01-01T00:00:00.000Z',
  })
}

function fakeApi(opts: { failIds?: string[]; unauthorizedIds?: string[] } = {}) {
  const calls: ApiRequest[] = []
  let inFlight = 0
  let maxInFlight = 0
  const api = async (req: ApiRequest): Promise<ApiResponse> => {
    calls.push(req)
    const imageId = req.path.split('/images/')[1]
    if (req.path === '/storefronts' && req.method === 'POST') {
      return { status: 201, body: { slug: SLUG, ownerToken: TOKEN, publicUrl: 'http://x/' } }
    }
    if (imageId && req.method === 'PUT') {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      if (opts.unauthorizedIds?.includes(imageId)) return { status: 401, body: { error: 'unauthorized' } }
      if (opts.failIds?.includes(imageId)) return { status: 500, body: { error: 'boom' } }
      return { status: 200, body: { imageId } }
    }
    if (imageId && req.method === 'DELETE') return { status: 200, body: { imageId } }
    if (req.method === 'PUT') return { status: 200, body: { slug: SLUG } }
    if (req.method === 'DELETE') return { status: 200, body: {} }
    return { status: 404, body: {} }
  }
  return { api, calls, maxInFlight: () => maxInFlight }
}
const puts = (calls: ApiRequest[]) => calls.filter((c) => c.method === 'PUT' && c.path.includes('/images/'))

afterEach(() => setStorefrontTransport(undefined))

describe('photosInUse and summary', () => {
  it('counts unavailable products and ignores products without a photo', () => {
    const s = sf([product('p1', A), product('p2', B, false), product('p3')])
    expect(photosInUse(s).map((p) => p.imageId)).toEqual([A, B])
  })
  it('counts the cover once, even when a product shares its Image_Id', () => {
    const own = buildPublishSummary(withCover(sf([product('p1', A)]), C))
    expect(own.photosInUsePreview.map((p) => p.imageId)).toEqual([C, A])
    const shared = buildPublishSummary(withCover(sf([product('p1', A)]), A))
    expect(shared.photosInUsePreview).toHaveLength(1)
  })
  it('sends nothing before confirm', () => {
    const f = fakeApi()
    setStorefrontTransport(f.api)
    const summary = buildPublishSummary(sf([product('p1', A)]))
    expect(summary.photosInUsePreview).toEqual([{ imageId: A, productName: 'Name p1' }])
    expect(summary.photoNotice).toMatch(/public/)
    expect(f.calls).toHaveLength(0)
  })
})

describe('uploadPhotosInUse', () => {
  it('sends the blob Content-Type and Owner_Token, with at most three in flight', async () => {
    const db = freshDb()
    const ids = ['D', 'E', 'F', 'G', 'H'].map(id)
    for (const i of ids) await addImage(db, i, 'image/jpeg')
    const f = fakeApi()
    setStorefrontTransport(f.api)
    const res = await uploadPhotosInUse(db, SLUG, TOKEN, sf(ids.map((i, k) => product(`p${k}`, i))), new Set())
    expect(res.failedCount).toBe(0)
    expect(res.uploadedImageIds.sort()).toEqual([...ids].sort())
    for (const c of puts(f.calls)) {
      expect(c.contentType).toBe('image/jpeg')
      expect(c.ownerToken).toBe(TOKEN)
    }
    expect(f.maxInFlight()).toBeLessThanOrEqual(3)
    expect(f.maxInFlight()).toBeGreaterThan(1)
  })
  it('uploads a photo shared by the cover and a product once', async () => {
    const db = freshDb()
    await addImage(db, A)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    const res = await uploadPhotosInUse(db, SLUG, TOKEN, withCover(sf([product('p1', A), product('p2', A)]), A), new Set())
    expect(res).toEqual({ uploadedImageIds: [A], failedCount: 0 })
    expect(puts(f.calls)).toHaveLength(1)
  })
  it('skips a product whose Image_Row is missing', async () => {
    const db = freshDb()
    await addImage(db, A)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    const res = await uploadPhotosInUse(db, SLUG, TOKEN, sf([product('p1', A), product('p2', B)]), new Set())
    expect(res).toEqual({ uploadedImageIds: [A], failedCount: 0 })
  })
  it('skips already uploaded ids', async () => {
    const db = freshDb()
    await addImage(db, A)
    await addImage(db, B)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    const res = await uploadPhotosInUse(db, SLUG, TOKEN, sf([product('p1', A), product('p2', B)]), new Set([A]))
    expect(res.uploadedImageIds).toEqual([B])
  })
  it('throws UnauthorizedError on 401', async () => {
    const db = freshDb()
    await addImage(db, A)
    setStorefrontTransport(fakeApi({ unauthorizedIds: [A] }).api)
    await expect(uploadPhotosInUse(db, SLUG, TOKEN, sf([product('p1', A)]), new Set())).rejects.toMatchObject({
      name: 'UnauthorizedError',
    })
  })
})

describe('confirmPublish / confirmUpdate', () => {
  it('keeps the shop published when some uploads fail and counts them', async () => {
    const db = freshDb()
    await addImage(db, A)
    await addImage(db, B)
    const f = fakeApi({ failIds: [B] })
    setStorefrontTransport(f.api)
    const res = await confirmPublish(stackOf(sf([product('p1', A), product('p2', B)])), db, 's1')
    expect(res.failedPhotoCount).toBe(1)
    const pub = await getPublication(db, 's1')
    expect(pub?.slug).toBe(SLUG)
    expect(pub?.uploadedImageIds).toEqual([A])
  })

  it('uploads only after the shop is published, then deletes unreferenced photos on update', async () => {
    const db = freshDb()
    for (const i of [A, B, C]) await addImage(db, i)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    await confirmPublish(stackOf(sf([product('p1', A), product('p2', B)])), db, 's1')
    expect(f.calls[0].path).toBe('/storefronts')
    f.calls.length = 0
    const res = await confirmUpdate(stackOf(sf([product('p1', A), product('p3', C)])), db, 's1')
    expect(res.failedPhotoCount).toBe(0)
    const order = f.calls.map((c) => `${c.method} ${c.path}`)
    expect(order).toEqual([
      `PUT /storefronts/${SLUG}/images/${C}`,
      `PUT /storefronts/${SLUG}`,
      `DELETE /storefronts/${SLUG}/images/${B}`,
    ])
    expect((await getPublication(db, 's1'))?.uploadedImageIds?.sort()).toEqual([A, C])
  })

  it('uploads the cover on publish and deletes it on update once nothing references it', async () => {
    const db = freshDb()
    for (const i of [A, B]) await addImage(db, i)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    await confirmPublish(stackOf(withCover(sf([product('p1', A)]), B)), db, 's1')
    expect(puts(f.calls).map((c) => c.path.split('/images/')[1]).sort()).toEqual([A, B])
    f.calls.length = 0
    await confirmUpdate(stackOf(sf([product('p1', A)])), db, 's1')
    expect(f.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `PUT /storefronts/${SLUG}`,
      `DELETE /storefronts/${SLUG}/images/${B}`,
    ])
    expect((await getPublication(db, 's1'))?.uploadedImageIds).toEqual([A])
  })

  it('keeps a photo on update when only the cover still references it', async () => {
    const db = freshDb()
    await addImage(db, A)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    await confirmPublish(stackOf(sf([product('p1', A)])), db, 's1')
    f.calls.length = 0
    await confirmUpdate(stackOf(withCover(sf([product('p2')]), A)), db, 's1')
    expect(f.calls.some((c) => c.method === 'DELETE')).toBe(false)
  })

  it('stops with UnauthorizedError on 401 during update', async () => {
    const db = freshDb()
    await addImage(db, A)
    await addImage(db, B)
    setStorefrontTransport(fakeApi().api)
    await confirmPublish(stackOf(sf([product('p1', A)])), db, 's1')
    setStorefrontTransport(fakeApi({ unauthorizedIds: [B] }).api)
    await expect(confirmUpdate(stackOf(sf([product('p1', A), product('p2', B)])), db, 's1')).rejects.toMatchObject({
      name: 'UnauthorizedError',
    })
  })

  it('re-uploads every photo when republishing after unpublish', async () => {
    const db = freshDb()
    await addImage(db, A)
    const f = fakeApi()
    setStorefrontTransport(f.api)
    const stack = stackOf(sf([product('p1', A)]))
    await confirmPublish(stack, db, 's1')
    await confirmUnpublish(stack, db, 's1')
    expect(await getPublication(db, 's1')).toBeUndefined()
    f.calls.length = 0
    await confirmPublish(stack, db, 's1')
    expect(puts(f.calls)).toHaveLength(1)
  })
})

describe('optional WhatsApp number', () => {
  const noNumber = (): Storefront => ({ ...sf([product('p1')]), whatsapp: '' })

  it('shows no WhatsApp notice in the summary when the number is empty', () => {
    expect(buildPublishSummary(noNumber()).whatsappNotice).toBe('')
    expect(buildPublishSummary(sf([product('p1')])).whatsappNotice).toContain('WhatsApp')
  })

  it('publishes a shop with no WhatsApp number', async () => {
    const db = freshDb()
    const { api, calls } = fakeApi()
    setStorefrontTransport(api)
    const res = await confirmPublish(stackOf(noNumber()), db, 's1')
    expect(res.slug).toBe(SLUG)
    const post = calls.find((c) => c.method === 'POST')!
    expect(JSON.parse(post.body ?? '{}').storefront.whatsapp).toBe('')
  })
})
