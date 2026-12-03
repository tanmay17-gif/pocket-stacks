import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { afterEach, describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { Stack, Storefront } from '../schema/stack'
import { setStorefrontTransport, type ApiRequest, type ApiResponse } from './api/storefrontClient'
import { savePublication } from './publicationStore'
import { confirmUpdate, PHOTO_UPLOAD_CONCURRENCY, uploadPhotosInUse } from './publisher'

let n = 0
const freshDb = () => new PocketStacksDB(`pub-prop-${n++}-${Math.random()}`)
const SLUG = 'shop-abc123'
const TOKEN = 'T'.repeat(43)
const imgId = (i: number) => `img${i}`.padEnd(22, 'x')

async function addImage(db: PocketStacksDB, imageId: string) {
  await db.images.add({
    id: imageId, stackId: 's1', blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }),
    mimeType: 'image/webp', width: 1, height: 1, byteSize: 3, createdAt: '2024-01-01T00:00:00.000Z',
  })
}

function recordingApi(delayMs = 0) {
  const puts: string[] = []
  const deletes: string[] = []
  let inFlight = 0
  let maxInFlight = 0
  const api = async (req: ApiRequest): Promise<ApiResponse> => {
    const imageId = req.path.split('/images/')[1]
    if (imageId && req.method === 'PUT') {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, delayMs))
      inFlight--
      puts.push(imageId)
      return { status: 200, body: { imageId } }
    }
    if (imageId && req.method === 'DELETE') {
      deletes.push(imageId)
      return { status: 200, body: { imageId } }
    }
    return { status: 200, body: { slug: SLUG } }
  }
  return { api, puts, deletes, maxInFlight: () => maxInFlight }
}

const POOL = 8
interface Prod { imageIdx: number | undefined; available: boolean }
const prodArb = fc.record({
  imageIdx: fc.option(fc.integer({ min: 0, max: POOL - 1 }), { nil: undefined }),
  available: fc.boolean(),
})
const subsetArb = fc.uniqueArray(fc.integer({ min: 0, max: POOL - 1 }), { maxLength: POOL })

function storefrontOf(prods: Prod[]): Storefront {
  return {
    shopName: 'S', themeId: 'classic', currency: 'INR', whatsapp: '911234567890',
    products: prods.map((p, i) => ({
      id: `p${i}`, name: `N${i}`, description: '', priceMinorUnits: 100, category: 'c',
      available: p.available, ...(p.imageIdx !== undefined ? { imageId: imgId(p.imageIdx) } : {}),
    })),
  } as Storefront
}

afterEach(() => setStorefrontTransport(undefined))

describe('Feature: landing-themes-photos, Property 16: Upload set equals referenced-minus-already-uploaded', () => {
  /** Validates: Requirements 11.4, 11.5, 11.7, 11.8, 11.11, 11.14 */
  it('uploads referenced ids with an Image_Row minus already uploaded, and deletes the dropped ones', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(prodArb, { maxLength: 12 }),
        subsetArb,
        subsetArb,
        async (prods, rowIdx, uploadedIdx) => {
          const db = freshDb()
          try {
            for (const i of rowIdx) await addImage(db, imgId(i))
            const f = recordingApi()
            setStorefrontTransport(f.api)
            const storefront = storefrontOf(prods)
            const already = new Set(uploadedIdx.map(imgId))

            const referenced = new Set(
              prods.filter((p) => p.imageIdx !== undefined).map((p) => imgId(p.imageIdx as number)),
            )
            const hasRow = new Set(rowIdx.map(imgId))
            const expected = [...referenced].filter((i) => hasRow.has(i) && !already.has(i)).sort()

            const res = await uploadPhotosInUse(db, SLUG, TOKEN, storefront, already)
            expect([...f.puts].sort()).toEqual(expected)
            expect([...res.uploadedImageIds].sort()).toEqual(expected)
            expect(res.failedCount).toBe(0)

            // Update path: ids deleted = old uploaded set minus ids still referenced.
            const f2 = recordingApi()
            setStorefrontTransport(f2.api)
            await savePublication(db, {
              stackId: 's1', slug: SLUG, ownerToken: TOKEN,
              publishedAt: '2024-01-01T00:00:00.000Z', uploadedImageIds: [...already],
            })
            await confirmUpdate({ storefront } as unknown as Stack, db, 's1')
            const expectedDeletes = [...already].filter((i) => !referenced.has(i)).sort()
            expect([...f2.deletes].sort()).toEqual(expectedDeletes)
          } finally {
            db.close()
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})

describe('Feature: landing-themes-photos, Property 17: Upload concurrency bound', () => {
  /** Validates: Requirements 11.13 */
  it('never has more than 3 PUTs in flight for 0 to 50 pending uploads', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 50 }), async (count) => {
        const db = freshDb()
        try {
          const prods: Prod[] = []
          for (let i = 0; i < count; i++) {
            await addImage(db, imgId(i))
            prods.push({ imageIdx: i, available: true })
          }
          const f = recordingApi(1)
          setStorefrontTransport(f.api)
          const res = await uploadPhotosInUse(db, SLUG, TOKEN, storefrontOf(prods), new Set())
          expect(f.maxInFlight()).toBeLessThanOrEqual(PHOTO_UPLOAD_CONCURRENCY)
          expect(f.maxInFlight()).toBeLessThanOrEqual(3)
          expect(res.uploadedImageIds).toHaveLength(count)
        } finally {
          db.close()
        }
      }),
      { numRuns: 100 },
    )
  })
})
