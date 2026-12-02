import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { saveStack } from '../data/repositories/stacksRepo'
import { StackSchema, type Stack } from '../schema/stack'
import { ORDER_STATUSES, type Order } from './api/contract'
import { importOrders } from './orderImporter'

const STACK_ID = 'stack-1'

const baseStack: Stack = StackSchema.parse({
  schemaVersion: 2,
  name: 'Shop',
  version: 1,
  collections: {},
  cards: [{ id: 'home', title: 'Home', components: [] }],
  questions: [],
})

const text = fc.stringMatching(/^[A-Za-z0-9 ]{1,20}$/)

const lineArb = fc.record({
  productId: fc.stringMatching(/^[a-z0-9]{1,8}$/),
  name: text,
  quantity: fc.integer({ min: 1, max: 99 }),
  unitPriceMinorUnits: fc.integer({ min: 0, max: 100_000 }),
  lineTotalMinorUnits: fc.integer({ min: 0, max: 1_000_000 }),
})

const orderArb: fc.Arbitrary<Order> = fc.record({
  orderId: fc.stringMatching(/^[A-Za-z0-9_-]{22,40}$/),
  slug: fc.constant('chai-corner-abc123'),
  status: fc.constantFrom(...ORDER_STATUSES),
  customerName: text,
  phone: fc.stringMatching(/^[0-9]{10}$/),
  address: fc.option(text, { nil: undefined }),
  note: fc.option(text, { nil: undefined }),
  lines: fc.array(lineArb, { minLength: 1, maxLength: 5 }),
  totalMinorUnits: fc.integer({ min: 0, max: 10_000_000 }),
  currency: fc.constant('INR'),
  createdAt: fc
    .date({ min: new Date('2024-01-01'), max: new Date('2030-01-01'), noInvalidDate: true })
    .map((d) => d.toISOString()),
  updatedAt: fc.constant('2024-01-01T00:00:00.000Z'),
})

const ordersArb = fc.uniqueArray(orderArb, {
  minLength: 1,
  maxLength: 5,
  selector: (o) => o.orderId,
})

async function freshDb(): Promise<PocketStacksDB> {
  const db = new PocketStacksDB(`import-${Math.random().toString(36).slice(2)}`)
  await saveStack(db, { id: STACK_ID, name: 'Shop', stack: baseStack, createdAt: '2024-01-01T00:00:00.000Z' })
  return db
}

// Record ids and createdAt are generated per import, so compare the content only.
async function snapshot(db: PocketStacksDB) {
  const rows = await db.records.where('stackId').equals(STACK_ID).toArray()
  const records = rows
    .map((r) => ({ collectionName: r.collectionName, data: r.data }))
    .sort((a, b) => String(a.data['orderId']).localeCompare(String(b.data['orderId'])))
  const stack = (await db.stacks.get(STACK_ID))?.stack
  return { records, stack }
}

describe('Property 6: Importing an order is idempotent', () => {
  /** **Validates: Requirements 7.1, 7.2, 7.3, 7.4** */
  it('importing the same orders K times equals importing them once', async () => {
    await fc.assert(
      fc.asyncProperty(ordersArb, fc.integer({ min: 1, max: 10 }), async (orders, k) => {
        const once = await freshDb()
        const many = await freshDb()
        try {
          await importOrders(orders, STACK_ID, once)
          for (let i = 0; i < k; i++) await importOrders(orders, STACK_ID, many)

          const a = await snapshot(once)
          const b = await snapshot(many)
          expect(b).toEqual(a)
          expect(b.records).toHaveLength(orders.length)
          expect(b.records.every((r) => r.data['paid'] === false)).toBe(true)
        } finally {
          once.close()
          many.close()
        }
      }),
      { numRuns: 100 },
    )
  })
})
