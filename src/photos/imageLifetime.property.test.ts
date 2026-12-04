import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { describe, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { Product, Stack } from '../schema/stack'
import { applyPatch, restoreToVersion, undoLastPatch } from '../data/versionHistory'
import { getVersionsForStack } from '../data/repositories/stackVersionsRepo'
import { saveImage } from './imageStore'

// Feature: landing-themes-photos, Property 12: Image_Row lifetime matches reachability from saved versions
// **Validates: Requirements 10.6, 10.7**

const STACK_ID = 's'
const PRODUCT_IDS = ['p0', 'p1', 'p2']

type Op =
  | { kind: 'set'; product: number } // patch: give the product a freshly saved photo
  | { kind: 'reuse'; product: number; from: number } // patch: point product at an image already used elsewhere (or none)
  | { kind: 'clear'; product: number } // patch: remove the product's imageId
  | { kind: 'cover'; set: boolean } // patch: give the storefront a fresh cover photo, or remove it
  | { kind: 'undo' }
  | { kind: 'restore'; pick: number } // redo-style jump to a retained version

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('set' as const), product: fc.nat(2) }),
  fc.record({ kind: fc.constant('reuse' as const), product: fc.nat(2), from: fc.nat(2) }),
  fc.record({ kind: fc.constant('clear' as const), product: fc.nat(2) }),
  fc.record({ kind: fc.constant('cover' as const), set: fc.boolean() }),
  fc.constant({ kind: 'undo' as const }),
  fc.record({ kind: fc.constant('restore' as const), pick: fc.nat(20) }),
)

const product = (id: string): Product => ({
  id,
  name: `Name ${id}`,
  description: '',
  priceMinorUnits: 100,
  category: 'cat',
  available: true,
})

const baseStack = (): Stack => ({
  schemaVersion: 1,
  name: 'Shop',
  version: 1,
  collections: {},
  cards: [{ id: 'c', title: 'Home', components: [] }],
  questions: [],
  storefront: {
    shopName: 'Shop',
    themeId: 'classic',
    currency: 'INR',
    whatsapp: '911234567890',
    products: PRODUCT_IDS.map(product),
  },
} as unknown as Stack)

let n = 0

async function currentProducts(db: PocketStacksDB): Promise<Product[]> {
  const row = await db.stacks.get(STACK_ID)
  return row?.stack.storefront?.products ?? []
}

async function setImage(
  db: PocketStacksDB,
  productIndex: number,
  imageId: string | undefined,
): Promise<void> {
  const products = await currentProducts(db)
  const previous = products[productIndex]!
  const next: Product = { ...previous }
  if (imageId === undefined) delete next.imageId
  else next.imageId = imageId
  await applyPatch(
    STACK_ID,
    { type: 'updateProduct', productId: previous.id, product: next, previous },
    { type: 'updateProduct', productId: previous.id, product: previous, previous: next },
    db,
  )
}

async function setCover(db: PocketStacksDB, imageId: string | undefined): Promise<void> {
  const row = await db.stacks.get(STACK_ID)
  const previous = row!.stack.storefront!
  const { coverImageId: _old, ...rest } = previous
  const next = imageId === undefined ? rest : { ...rest, coverImageId: imageId }
  await applyPatch(
    STACK_ID,
    { type: 'setStorefront', storefront: next, previous } as never,
    { type: 'setStorefront', storefront: previous, previous: next } as never,
    db,
  )
}
async function assertInvariant(db: PocketStacksDB, everSaved: Set<string>): Promise<void> {
  const row = await db.stacks.get(STACK_ID)
  const versions = await getVersionsForStack(db, STACK_ID)
  const haystack = JSON.stringify([
    row?.stack,
    ...versions.map((v) => [v.patch, v.inversePatch]),
  ])
  const present = new Set((await db.images.toArray()).map((r) => r.id))
  for (const id of everSaved) {
    const reachable = haystack.includes(id)
    if (reachable !== present.has(id)) {
      throw new Error(
        `Image ${id}: reachable=${reachable} but row exists=${present.has(id)}`,
      )
    }
  }
  for (const id of present) {
    if (!everSaved.has(id)) throw new Error(`Unexpected Image_Row ${id}`)
  }
}

describe('Property 12: Image_Row lifetime matches reachability from saved versions', () => {
  it('an Image_Row exists iff its id is referenced by the stack or any stored patch/inversePatch', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 12 }), async (ops) => {
        const db = new PocketStacksDB(`img-p12-${n++}-${Math.random()}`)
        try {
          await db.stacks.put({
            id: STACK_ID,
            name: 'Shop',
            createdAt: '2024-01-01T00:00:00.000Z',
            stack: baseStack(),
          })
          const everSaved = new Set<string>()

          for (const op of ops) {
            switch (op.kind) {
              case 'set': {
                const saved = await saveImage(db, STACK_ID, {
                  blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }),
                  width: 10,
                  height: 10,
                  mimeType: 'image/webp',
                })
                if (!saved.ok) throw new Error('saveImage failed')
                everSaved.add(saved.id)
                await setImage(db, op.product, saved.id)
                break
              }
              case 'reuse': {
                const products = await currentProducts(db)
                await setImage(db, op.product, products[op.from]?.imageId)
                break
              }
              case 'cover': {
                let id: string | undefined
                if (op.set) {
                  const saved = await saveImage(db, STACK_ID, {
                    blob: new Blob([new Uint8Array([4, 5, 6])], { type: 'image/webp' }),
                    width: 10,
                    height: 10,
                    mimeType: 'image/webp',
                  })
                  if (!saved.ok) throw new Error('saveImage failed')
                  everSaved.add(saved.id)
                  id = saved.id
                }
                await setCover(db, id)
                break
              }
              case 'clear':
                await setImage(db, op.product, undefined)
                break
              case 'undo':
                await undoLastPatch(STACK_ID, db)
                break
              case 'restore': {
                const versions = await getVersionsForStack(db, STACK_ID)
                if (versions.length > 0) {
                  await restoreToVersion(
                    STACK_ID,
                    versions[op.pick % versions.length]!.id,
                    db,
                  )
                }
                break
              }
            }
            await assertInvariant(db, everSaved)
          }
        } finally {
          db.close()
        }
      }),
      { numRuns: 100 },
    )
  }, 120_000)
})
