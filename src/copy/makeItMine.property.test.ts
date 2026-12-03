import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { Stack } from '../schema/stack'
import { buildCopyStack, saveCopy } from './makeItMine'

// Feature: landing-alerts-remix, Property 1: Copies never contain private data
// **Validates: Requirements 13.8, 13.9, 13.10, 13.11, 13.19, 16.2**

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const B64URL = ALNUM + '-_'
const chars = (alphabet: string, len: number) =>
  fc.array(fc.constantFrom(...alphabet.split('')), { minLength: len, maxLength: len }).map((a) => a.join(''))

// Private values carry an unlikely marker so a leak is unambiguous. Non-private text is lowercase letters.
const nameArb = fc.stringMatching(/^[a-z]{3,12}$/)
const privateArb: fc.Arbitrary<Priv> = fc.record({
  ownerToken: chars(B64URL, 40).map((s) => 'ZQT' + s),
  slug: chars('abcdefghijklmnopqrstuvwxyz0123456789', 8).map((s) => 'zqs-' + s),
  shopNumber: fc.stringMatching(/^[1-9][0-9]{11}$/),
  phones: fc.array(fc.stringMatching(/^[1-9][0-9]{11}$/), { minLength: 1, maxLength: 3 }),
  customers: fc.array(chars('abcdefghij', 8).map((s) => 'ZQCust' + s), { minLength: 1, maxLength: 3 }),
  imageIds: fc.uniqueArray(chars(B64URL, 19).map((s) => 'ZQI' + s), { minLength: 1, maxLength: 4 }),
  names: fc.record({ shop: nameArb, stack: nameArb }),
  productNames: fc.uniqueArray(nameArb, { minLength: 1, maxLength: 4 }),
  recordCount: fc.integer({ min: 1, max: 3 }),
})

type Priv = {
  ownerToken: string
  slug: string
  shopNumber: string
  phones: string[]
  customers: string[]
  imageIds: string[]
  names: { shop: string; stack: string }
  productNames: string[]
  recordCount: number
}

function buildSource(p: Priv): Stack {
  return {
    schemaVersion: 1,
    name: p.names.stack,
    version: 3,
    collections: { items: { fields: [{ type: 'text', name: 'title' }] } },
    cards: [{ id: 'home', title: 'Home', components: [{ type: 'text', content: 'Hello' }] }],
    questions: [],
    settings: { currency: 'INR', whatsapp: p.shopNumber.slice(0, 12) },
    storefront: {
      shopName: p.names.shop,
      themeId: 'classic',
      currency: 'INR',
      whatsapp: p.shopNumber,
      products: p.productNames.map((n, i) => ({
        id: `p${i}`,
        name: n,
        description: '',
        priceMinorUnits: 100,
        category: 'c',
        available: true,
        imageId: p.imageIds[i % p.imageIds.length],
      })),
    },
  } as Stack
}

let n = 0

async function snapshot(db: PocketStacksDB): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const table of db.tables) {
    const pk = table.schema.primKey.keyPath as string
    for (const row of await table.toArray()) {
      const { blob: _blob, ...rest } = row as Record<string, unknown>
      out.set(`${table.name}:${String((row as Record<string, unknown>)[pk])}`, JSON.stringify(rest))
    }
  }
  return out
}

describe('Property 1: Copies never contain private data', () => {
  it('serialized Copy_Stack and rows written by saveCopy hold no private value; source unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(privateArb, async (p) => {
        const source = buildSource(p)
        const sourceBefore = structuredClone(source)
        // Extra private keys a malformed payload could carry; they must never be copied.
        const dirty = {
          ...source,
          slug: p.slug,
          ownerToken: p.ownerToken,
          publication: { slug: p.slug, ownerToken: p.ownerToken },
          records: p.customers.map((c) => ({ customer: c })),
        } as unknown as Stack
        const dirtyBefore = structuredClone(dirty)

        const privateValues = [
          p.ownerToken, p.slug, p.shopNumber, ...p.phones, ...p.customers, ...p.imageIds,
        ]

        const db = new PocketStacksDB(`copy-prop-${n++}-${Math.random()}`)
        try {
          // Seed private device data around the source.
          await db.stacks.put({ id: 'src', name: source.name, stack: source, createdAt: '2024-01-01T00:00:00.000Z' })
          for (let i = 0; i < p.recordCount; i++) {
            await db.records.add({
              id: `r${i}`, stackId: 'src', collectionName: 'items',
              data: { customer: p.customers[i % p.customers.length], phone: p.phones[i % p.phones.length] },
              createdAt: '2024-01-01T00:00:00.000Z',
            } as never)
            await db.bills.add({
              id: `b${i}`, stackId: 'src', data: { customer: p.customers[0], phone: p.phones[0] },
              createdAt: '2024-01-01T00:00:00.000Z',
            } as never)
          }
          await db.publications.put({
            stackId: 'src', slug: p.slug, ownerToken: p.ownerToken,
            publishedAt: '2024-01-01T00:00:00.000Z', uploadedImageIds: p.imageIds,
          })
          await db.orderCache.put({
            stackId: 'src', updatedAt: '2024-01-01T00:00:00.000Z',
            orders: [{ id: 'o1', customerName: p.customers[0], phone: p.phones[0] }],
          } as never)
          for (const id of p.imageIds) {
            await db.images.put({
              id, stackId: 'src', blob: new Blob([new Uint8Array([1])]), mimeType: 'image/webp',
              width: 1, height: 1, byteSize: 1, createdAt: '2024-01-01T00:00:00.000Z',
            })
          }

          const before = await snapshot(db)

          // Pure build, from both a clean and a dirty source.
          for (const src of [source, dirty]) {
            const json = JSON.stringify(buildCopyStack(src, [source.name]))
            for (const v of privateValues) expect(json).not.toContain(v)
          }

          const row = await saveCopy(db, dirty)

          // Every row added or changed by saveCopy.
          const after = await snapshot(db)
          const written: string[] = []
          for (const [key, value] of after) if (before.get(key) !== value) written.push(value)
          expect(written.length).toBeGreaterThan(0)
          for (const value of written) {
            for (const v of privateValues) expect(value).not.toContain(v)
          }
          expect(JSON.stringify(row)).not.toContain(p.shopNumber)

          // No records, bills, publications or images were created for the copy.
          expect(await db.records.where('stackId').equals(row.id).count()).toBe(0)
          expect(await db.bills.where('stackId').equals(row.id).count()).toBe(0)
          expect(await db.publications.get(row.id)).toBeUndefined()
          expect(await db.images.where('stackId').equals(row.id).count()).toBe(0)

          // The source is unchanged, in memory and in its stored row.
          expect(source).toEqual(sourceBefore)
          expect(dirty).toEqual(dirtyBefore)
          expect((await db.stacks.get('src'))?.stack).toEqual(sourceBefore)
        } finally {
          db.close()
          await db.delete()
        }
      }),
      { numRuns: 100 },
    )
  }, 120_000)

  it('is a no-op example: a Copy_Source with a Shop_Number yields an empty whatsapp', () => {
    const copy = buildCopyStack({
      schemaVersion: 1, name: 'a', version: 1,
      collections: {}, cards: [{ id: 'h', title: 'H', components: [] }], questions: [],
      storefront: { shopName: 's', themeId: 'classic', currency: 'INR', whatsapp: '919999999999', products: [] },
    } as unknown as Stack)
    expect(copy.storefront?.whatsapp).toBe('')
  })
})
