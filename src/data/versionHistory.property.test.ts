import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB, type Patch } from './db'
import type { Product, Stack } from '../schema/stack'
import {
  applyPatch,
  buildVersionSnapshot,
  restoreToVersion,
} from './versionHistory'
import { getVersionsForStack } from './repositories/stackVersionsRepo'

// Feature: landing-alerts-remix, Property 2: Rewind exact restore and round trip
// **Validates: Requirements 15.5, 15.8, 15.15, 15.16, 16.3**

const STACK_ID = 's'

type Op =
  | { kind: 'rename'; title: string }
  | { kind: 'question'; label: string }
  | { kind: 'field'; label: string }
  | { kind: 'price'; product: number; price: number }

const text = fc.string({ minLength: 1, maxLength: 20 })
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('rename' as const), title: text }),
  fc.record({ kind: fc.constant('question' as const), label: text }),
  fc.record({ kind: fc.constant('field' as const), label: text }),
  fc.record({
    kind: fc.constant('price' as const),
    product: fc.nat(1),
    price: fc.integer({ min: 1, max: 100000 }),
  }),
)

const product = (id: string): Product => ({
  id,
  name: `Name ${id}`,
  description: '',
  priceMinorUnits: 100,
  category: 'cat',
  available: true,
})

const stackArb: fc.Arbitrary<Stack> = fc
  .record({ name: text, title: text, shop: text })
  .map(
    ({ name, title, shop }) =>
      ({
        schemaVersion: 1,
        name,
        version: 1,
        collections: { items: { fields: [{ type: 'text', name: 'f0' }] } },
        cards: [{ id: 'c', title, components: [] }],
        questions: [],
        storefront: {
          shopName: shop,
          themeId: 'classic',
          currency: 'INR',
          whatsapp: '911234567890',
          products: [product('p0'), product('p1')],
        },
      }) as unknown as Stack,
  )

let n = 0

async function stored(db: PocketStacksDB): Promise<Stack> {
  return (await db.stacks.get(STACK_ID))!.stack
}

async function applyOp(db: PocketStacksDB, op: Op, i: number): Promise<void> {
  const current = await stored(db)
  let patch: Patch
  let inverse: Patch
  switch (op.kind) {
    case 'rename': {
      const old = current.cards[0]!.title
      patch = { type: 'renameCard', cardId: 'c', newTitle: op.title, oldTitle: old }
      inverse = { type: 'renameCard', cardId: 'c', newTitle: old, oldTitle: op.title }
      break
    }
    case 'question': {
      const question = { id: `q${i}`, label: op.label, from: 'items' }
      patch = { type: 'addQuestion', question }
      inverse = { type: 'removeQuestion', questionId: question.id, question }
      break
    }
    case 'field': {
      const field = { type: 'text' as const, name: `f${i + 1}`, label: op.label }
      patch = { type: 'addField', collectionName: 'items', field }
      inverse = { type: 'removeField', collectionName: 'items', fieldName: field.name }
      break
    }
    case 'price': {
      const previous = current.storefront!.products[op.product]!
      const next = { ...previous, priceMinorUnits: op.price }
      patch = { type: 'updateProduct', productId: previous.id, product: next, previous }
      inverse = { type: 'updateProduct', productId: previous.id, product: previous, previous: next }
      break
    }
  }
  await applyPatch(STACK_ID, patch, inverse, db)
}

describe('Feature: landing-alerts-remix, Property 2: Rewind exact restore and round trip', () => {
  // Version rows sort by createdAt (ms); give each write a distinct timestamp.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-06-01T00:00:00.000Z') })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('restoreToVersion(i) equals buildVersionSnapshot(i); restoring back round-trips; records and Publication untouched', async () => {
    await fc.assert(
      fc.asyncProperty(
        stackArb,
        fc.array(opArb, { minLength: 1, maxLength: 8 }),
        fc.nat(),
        async (stack, ops, pick) => {
          const db = new PocketStacksDB(`rewind-p2-${n++}-${Math.random()}`)
          try {
            await db.stacks.put({
              id: STACK_ID,
              name: 'Shop',
              createdAt: '2024-01-01T00:00:00.000Z',
              stack,
            })
            await db.records.put({
              id: 'r1',
              stackId: STACK_ID,
              collectionName: 'items',
              data: { f0: 'x' },
              createdAt: '2024-01-01T00:00:00.000Z',
            })
            await db.publications.put({
              stackId: STACK_ID,
              slug: 'shop-1',
              ownerToken: 'tok',
              publishedAt: '2024-01-02T00:00:00.000Z',
            })

            for (const [i, op] of ops.entries()) {
              vi.advanceTimersByTime(10)
              await applyOp(db, op, i)
            }

            const recordsBefore = await db.records.toArray()
            const publicationsBefore = await db.publications.toArray()
            const original = structuredClone(await stored(db))

            const versions = await getVersionsForStack(db, STACK_ID) // newest first
            const newestId = versions[0]!.id
            const target = versions[pick % versions.length]!
            const expected = buildVersionSnapshot(original, versions, target.id)

            vi.advanceTimersByTime(10)
            await restoreToVersion(STACK_ID, target.id, db)
            expect(await stored(db)).toEqual(expected)

            // Rewind forward to the step that was newest before the first restore.
            vi.advanceTimersByTime(10)
            await restoreToVersion(STACK_ID, newestId, db)
            expect(await stored(db)).toEqual(original)

            expect(await db.records.toArray()).toEqual(recordsBefore)
            expect(await db.publications.toArray()).toEqual(publicationsBefore)
          } finally {
            db.close()
          }
        },
      ),
      { numRuns: 100 },
    )
  }, 120_000)
})
