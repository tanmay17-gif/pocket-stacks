import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { Storefront } from '../schema/stack'
import { setStorefrontTransport, type ApiRequest, type ApiResponse } from '../storefront/api/storefrontClient'
import { PUBLISH_AGAIN_MESSAGE } from '../storefront/ordersInbox'
import { getPublication, savePublication } from '../storefront/publicationStore'
import { buildPublishSummary } from '../storefront/publisher'
import { PhotoFailure, PhotoSummary, retryPhotoUpload } from './PublishSheet'

let n = 0
const freshDb = () => new PocketStacksDB(`sheet-photos-${n++}-${Math.random()}`)
const A = 'A'.repeat(22)
const B = 'B'.repeat(22)
const SLUG = 'shop-abc123'
const TOKEN = 'T'.repeat(43)

const product = (pid: string, imageId: string) => ({
  id: pid, name: `Name ${pid}`, description: '', priceMinorUnits: 100, category: 'c', available: true, imageId,
})
const storefront = { shopName: 'S', themeId: 'classic', currency: 'INR', whatsapp: '911234567890', products: [product('p1', A), product('p2', B)] } as Storefront

async function seed(db: PocketStacksDB) {
  for (const id of [A, B]) {
    await db.images.add({
      id, stackId: 's1', blob: new Blob([new Uint8Array([1])], { type: 'image/webp' }),
      mimeType: 'image/webp', width: 1, height: 1, byteSize: 1, createdAt: '2024-01-01T00:00:00.000Z',
    })
  }
  await savePublication(db, { stackId: 's1', slug: SLUG, ownerToken: TOKEN, publishedAt: 'x', uploadedImageIds: [] })
}
const transport = (status: (id: string) => number) => async (req: ApiRequest): Promise<ApiResponse> => {
  const id = req.path.split('/images/')[1] ?? ''
  const s = status(id)
  return { status: s, body: s === 200 ? { imageId: id } : { error: 'x' } }
}

afterEach(() => setStorefrontTransport(undefined))

describe('PublishSheet photo summary', () => {
  it('shows the photo count, one thumbnail slot per photo and the public notice', () => {
    const s = buildPublishSummary(storefront)
    const html = renderToStaticMarkup(
      createElement(PhotoSummary, { db: freshDb(), photos: s.photosInUsePreview, notice: s.photoNotice }),
    )
    expect(html).toContain('2 photos will become public')
    expect(html.match(/<span /g)).toHaveLength(2)
    expect(html).toContain(s.photoNotice)
  })
})

describe('PublishSheet cover in the summary', () => {
  it('counts the cover and a shared Image_Id once', () => {
    const own = buildPublishSummary({ ...storefront, coverImageId: 'C'.repeat(22) } as Storefront)
    const ownHtml = renderToStaticMarkup(
      createElement(PhotoSummary, { db: freshDb(), photos: own.photosInUsePreview, notice: own.photoNotice }),
    )
    expect(ownHtml).toContain('3 photos will become public')
    const shared = buildPublishSummary({ ...storefront, coverImageId: A } as Storefront)
    expect(shared.photosInUsePreview).toHaveLength(2)
  })
})

describe('PublishSheet photo failure', () => {
  it('shows the failed count with a Try again button', () => {
    const html = renderToStaticMarkup(createElement(PhotoFailure, { count: 2, busy: false, onRetry: () => {} }))
    expect(html).toContain('2 photos could not be sent')
    expect(html).toContain('Try again')
  })
  it('renders nothing when no photo failed', () => {
    expect(renderToStaticMarkup(createElement(PhotoFailure, { count: 0, busy: false, onRetry: () => {} }))).toBe('')
  })
})

describe('retryPhotoUpload', () => {
  it('re-runs the uploads, records the sent photos and reports what still fails', async () => {
    const db = freshDb()
    await seed(db)
    setStorefrontTransport(transport((id) => (id === B ? 500 : 200)))
    expect(await retryPhotoUpload(db, 's1', storefront)).toEqual({ kind: 'done', failedPhotoCount: 1 })
    expect((await getPublication(db, 's1'))?.uploadedImageIds).toEqual([A])
    setStorefrontTransport(transport(() => 200))
    expect(await retryPhotoUpload(db, 's1', storefront)).toEqual({ kind: 'done', failedPhotoCount: 0 })
    expect((await getPublication(db, 's1'))?.uploadedImageIds?.sort()).toEqual([A, B])
  })
  it('returns unauthorized on a 401, for the existing publish-again message', async () => {
    const db = freshDb()
    await seed(db)
    setStorefrontTransport(transport(() => 401))
    expect(await retryPhotoUpload(db, 's1', storefront)).toEqual({ kind: 'unauthorized' })
    expect(PUBLISH_AGAIN_MESSAGE).toMatch(/published again/)
  })
})
