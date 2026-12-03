import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { PocketStacksDB } from '../data/db'
import type { Order } from '../storefront/api/contract'
import { createAlertCenter, type AlertCenter } from './alertCenter'

// Feature: landing-alerts-remix, Property 3: One order, one alert
// **Validates: Requirements 9.5, 9.10, 9.15, 11.13, 16.4**

const SHOPS = ['shop-a', 'shop-b', 'shop-c']

interface Spec {
  id: string
  shop: string
  status: 'new' | 'accepted'
}

function makeOrder(s: Spec): Order {
  return {
    orderId: s.id,
    slug: s.shop,
    status: s.status,
    customerName: 'c',
    phone: '1',
    lines: [{ productId: 'p', name: 'n', quantity: 1, unitMinorUnits: 1, lineTotalMinorUnits: 1 }],
    totalMinorUnits: 1,
    currency: 'USD',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  } as unknown as Order
}

const specsArb = fc
  .uniqueArray(
    fc.record({
      id: fc.integer({ min: 0, max: 14 }).map((n) => `ord-${n}`),
      shop: fc.constantFrom(...SHOPS),
      status: fc.constantFrom<'new' | 'accepted'>('new', 'new', 'accepted'),
    }),
    { selector: (s) => s.id, minLength: 1, maxLength: 12 },
  )

const stepArb = (n: number) =>
  fc.record({
    tab: fc.constantFrom(0, 1),
    both: fc.boolean(), // both tabs poll at the same moment
    shop: fc.constantFrom(...SHOPS),
    picks: fc.array(fc.integer({ min: 0, max: Math.max(0, n - 1) }), { maxLength: 10 }), // repeats, any order
    reload: fc.boolean(), // reload a tab after this step
  })

const scenarioArb = specsArb.chain((specs) =>
  fc.record({ specs: fc.constant(specs), steps: fc.array(stepArb(specs.length), { minLength: 1, maxLength: 12 }) }),
)

let counter = 0
const dbs: PocketStacksDB[] = []
afterEach(async () => {
  for (const d of dbs.splice(0)) {
    d.close()
    await d.delete()
  }
})

describe('Property 3: One order, one alert', () => {
  it('raises exactly one alert per new Order_Id across two tabs and reloads', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ specs, steps }) => {
        const db = new PocketStacksDB(`alert-prop-${counter++}`)
        dbs.push(db)
        const raised: string[] = []
        const make = (): AlertCenter =>
          createAlertCenter({ db, raise: (_shop, orders) => void raised.push(...orders.map((o) => o.orderId)) })
        const tabs: AlertCenter[] = [make(), make()]
        // Each tab's first poll of a shop is a first snapshot, so warm every shop with an empty poll.
        const warm = async (i: number) => {
          for (const shop of SHOPS) await tabs[i].handleOrders(shop, [])
        }
        await Promise.all([warm(0), warm(1)])

        const polled = new Set<string>()
        for (const step of steps) {
          const orders = step.picks.map((p) => specs[p]).filter((s) => s.shop === step.shop)
          for (const s of orders) polled.add(s.id)
          const batch = orders.map(makeOrder)
          if (step.both) {
            await Promise.all([tabs[0].handleOrders(step.shop, batch), tabs[1].handleOrders(step.shop, [...batch].reverse())])
          } else {
            await tabs[step.tab].handleOrders(step.shop, batch)
          }
          if (step.reload) {
            tabs[step.tab] = make() // simulated reload: fresh in-memory state, same ledger
            await warm(step.tab)
          }
        }

        const expected = specs.filter((s) => s.status === 'new' && polled.has(s.id)).map((s) => s.id)
        expect([...raised].sort()).toEqual([...expected].sort())
        expect(new Set(raised).size).toBe(raised.length)
      }),
      { numRuns: 100 },
    )
  }, 120_000)
})
