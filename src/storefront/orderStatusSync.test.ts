import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { saveStack } from '../data/repositories/stacksRepo'
import { StackSchema } from '../schema/stack'
import type { Order, OrderStatus } from './api/contract'
import { computeDashboardFigures } from './homeDashboard'
import { importOrders } from './orderImporter'

const STACK_ID = 'shop'
const stack = StackSchema.parse({
  schemaVersion: 1,
  name: 'Shop',
  version: 1,
  collections: {},
  cards: [{ id: 'home', title: 'Home', components: [] }],
  questions: [],
})
const order = (orderId: string, status: OrderStatus): Order => ({
  orderId,
  slug: 'chai-corner-abc123',
  status,
  customerName: 'Asha',
  phone: '9876543210',
  lines: [{ productId: 'p1', name: 'Tea', quantity: 1, unitPriceMinorUnits: 1500, lineTotalMinorUnits: 1500 }],
  totalMinorUnits: 1500,
  currency: 'INR',
  createdAt: '2026-12-02T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
})
const ID_A = 'A'.repeat(22)
const ID_B = 'B'.repeat(22)

async function setup() {
  const db = new PocketStacksDB(`status-sync-${Math.random().toString(36).slice(2)}`)
  await saveStack(db, { id: STACK_ID, name: 'Shop', stack, createdAt: '2026-01-01T00:00:00.000Z' })
  return db
}
const newCount = async (db: PocketStacksDB) => computeDashboardFigures(await db.records.toArray(), '2026-12-02').newOrderCount

describe('dashboard "New orders"', () => {
  it('counts only orders whose status is still new', async () => {
    const db = await setup()
    await importOrders([order(ID_A, 'new'), order(ID_B, 'new')], STACK_ID, db)
    expect(await newCount(db)).toBe(2)
    for (const [status, expected] of [['accepted', 1], ['ready', 1], ['delivered', 1]] as const) {
      await importOrders([order(ID_A, status)], STACK_ID, db)
      expect(await newCount(db), status).toBe(expected)
    }
    await importOrders([order(ID_B, 'cancelled')], STACK_ID, db)
    expect(await newCount(db)).toBe(0)
  })
  it('keeps what the owner edited when the status follows the order', async () => {
    const db = await setup()
    await importOrders([order(ID_A, 'new')], STACK_ID, db)
    const rec = (await db.records.toArray())[0]!
    await db.records.update(rec.id, { data: { ...rec.data, paid: true, note: 'by hand' } })
    await importOrders([order(ID_A, 'delivered')], STACK_ID, db)
    const after = (await db.records.toArray())[0]!
    expect(after.data).toMatchObject({ status: 'delivered', paid: true, note: 'by hand', cancelled: false })
    expect(await db.records.count()).toBe(1)
  })
  it('does not count a record that is not new, whatever else it holds', () => {
    const rec = (data: Record<string, unknown>) => ({ id: 'x', stackId: 's', collectionName: 'orders', data }) as never
    const f = computeDashboardFigures([rec({ status: 'accepted' }), rec({ status: 'ready' }), rec({ status: 'delivered' }), rec({ status: 'New' }), rec({})], 'd')
    expect(f.newOrderCount).toBe(0)
  })
})

describe('tracking page status labels', () => {
  it('never split a word, even though the page allows breaking anywhere', () => {
    const css = readFileSync(new URL('./customerPage/customerPage.css', import.meta.url), 'utf8')
    expect(css).toMatch(/overflow-wrap:\s*anywhere/) // the page default that caused the split
    const step = /\.ps-timeline__step\s*\{([^}]*)\}/.exec(css)![1]!
    expect(step).toMatch(/overflow-wrap:\s*normal/)
    expect(step).toMatch(/word-break:\s*normal/)
    expect(step).toMatch(/min-width:\s*min-content/)
  })
})
