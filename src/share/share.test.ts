import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PocketStacksDB, type StackRow } from '../data/db'
import { getStack } from '../data/repositories/stacksRepo'
import { saveStack } from '../data/repositories/stacksRepo'
import { stackArbitrary } from '../engine/engine.test'
import { StackSchema } from '../schema/stack'
import { decode, encode } from './codec'
import { composeWaMessage, OrderDataSchema, type Catalog } from './orderForm'
import { confirmImport, decodeOrderCode } from './orderImport'
import { buildShareUrl } from './stackShare'

// Keys that clash with Object.prototype make equality checks flaky, so they are never generated.
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
// Referenced by later properties (9.2, 9.3) added to this file.
export const orderDataArbitrary = fc.record({
  catalogCollectionName: fc.string({ minLength: 1, maxLength: 20 }),
  fields: fc.dictionary(
    fc.string({ minLength: 1, maxLength: 12 }).filter((k) => !RESERVED_KEYS.has(k)),
    fc.oneof(fc.string({ maxLength: 40 }), fc.integer(), fc.boolean()),
    { maxKeys: 8 },
  ),
  orderId: fc.uuid(),
})

describe('share codec properties', () => {
  // Feature: whatsapp-sharing, Property 1: Stack codec round-trip
  // **Validates: Requirements 13.1**
  it('Property 1: Stack codec round-trip', async () => {
    await fc.assert(
      fc.asyncProperty(stackArbitrary, async (stack) => {
        const json = JSON.stringify(stack)
        const encoded = await encode(json)
        // Overflowing stacks are handled by the file fallback, not the codec.
        fc.pre(encoded.ok)
        if (!encoded.ok) return
        const decoded = await decode(encoded.value)
        expect(decoded.ok).toBe(true)
        if (!decoded.ok) return
        expect(decoded.value).toBe(json)
        expect(JSON.parse(decoded.value)).toEqual(JSON.parse(json))
      }),
      { numRuns: 50 },
    )
  })

  // Feature: whatsapp-sharing, Property 3: Invalid base64url rejected
  // **Validates: Requirements 13.3, 1.6**
  it('Property 3: Invalid base64url rejected', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1 }).filter((s) => /[^A-Za-z0-9\-_]/.test(s)),
        async (input) => {
          const result = await decode(input)
          expect(result.ok).toBe(false)
        },
      ),
      { numRuns: 100 },
    )
  })

  // Feature: whatsapp-sharing, Property 2: Order code round-trip
  // **Validates: Requirements 13.2**
  it('Property 2: Order code round-trip', async () => {
    await fc.assert(
      fc.asyncProperty(orderDataArbitrary, async (order) => {
        const encoded = await encode(JSON.stringify(order))
        fc.pre(encoded.ok)
        if (!encoded.ok) return
        const decoded = await decode(encoded.value)
        expect(decoded.ok).toBe(true)
        if (!decoded.ok) return
        const parsed = OrderDataSchema.parse(JSON.parse(decoded.value))
        expect(parsed).toEqual(JSON.parse(JSON.stringify(order)))
      }),
      { numRuns: 50 },
    )
  })

  // Feature: whatsapp-sharing, Property 4: Share URL never contains record data
  // **Validates: Requirements 7.1, 7.2**
  it('Property 4: Share URL never contains record data', async () => {
    await fc.assert(
      fc.asyncProperty(stackArbitrary, async (stack) => {
        const result = await buildShareUrl(stack, 'https://example.com/')
        fc.pre(result.kind === 'url')
        if (result.kind !== 'url') return
        const fragment = result.url.split('#')[1]
        const decoded = await decode(fragment)
        expect(decoded.ok).toBe(true)
        if (!decoded.ok) return
        const obj = JSON.parse(decoded.value)
        expect(() => StackSchema.parse(obj)).not.toThrow()
        expect(obj).not.toHaveProperty('recordRows')
      }),
      { numRuns: 50 },
    )
  })

  // Feature: whatsapp-sharing, Property 5: Composed message within WhatsApp limit
  // **Validates: Requirements 10.3**
  it('Property 5: Composed message within WhatsApp limit', () => {
    fc.assert(
      fc.property(
        fc.tuple(orderDataArbitrary, fc.string({ maxLength: 6000 })),
        ([order, orderCode]) => {
          const catalog = {
            collectionName: order.catalogCollectionName,
            fields: Object.keys(order.fields).map((name) => ({ type: 'text' as const, name })),
            ownerPhone: '15551234567',
          }
          const message = composeWaMessage(catalog, order, orderCode)
          expect(message.length).toBeLessThanOrEqual(4096)
        },
      ),
      { numRuns: 100 },
    )
  })
})

describe('share import properties', () => {
  let counter = 0

  // Feature: whatsapp-sharing, Property 6: Duplicate order code always detected
  // **Validates: Requirements 11.4, 11.5**
  it('Property 6: Duplicate order code always detected', async () => {
    await fc.assert(
      fc.asyncProperty(orderDataArbitrary, fc.uuid(), async (order, stackId) => {
        const encoded = await encode(JSON.stringify(order))
        fc.pre(encoded.ok)
        if (!encoded.ok) return
        const orderCode = encoded.value
        const catalog: Catalog = {
          collectionName: order.catalogCollectionName,
          fields: [],
        } as unknown as Catalog
        const db = new PocketStacksDB(`share-test-p6-${counter++}`)
        try {
          const orderData = OrderDataSchema.parse(JSON.parse(JSON.stringify(order)))
          await confirmImport(orderData, orderCode, stackId, catalog, db)
          const result = await decodeOrderCode(orderCode, db, stackId, catalog)
          expect(result).toEqual({ status: 'duplicate' })
        } finally {
          db.close()
          await db.delete()
        }
      }),
      { numRuns: 50 },
    )
  })

  // Feature: whatsapp-sharing, Property 7: forkedFrom set correctly on import
  // **Validates: Requirements 5.1**
  it('Property 7: forkedFrom set correctly on import', async () => {
    await fc.assert(
      fc.asyncProperty(stackArbitrary, async (stack) => {
        const db = new PocketStacksDB(`share-test-p7-${counter++}`)
        try {
          // Mirrors SharePreviewCard's onAdd logic.
          const enriched = {
            ...structuredClone(stack),
            forkedFrom: { name: stack.name, version: stack.version },
          }
          const row: StackRow = {
            id: crypto.randomUUID(),
            name: enriched.name,
            stack: enriched,
            createdAt: new Date().toISOString(),
          }
          await saveStack(db, row)
          const saved = await getStack(db, row.id)
          expect(saved?.stack.forkedFrom).toEqual({
            name: stack.name,
            version: stack.version,
          })
        } finally {
          db.close()
          await db.delete()
        }
      }),
      { numRuns: 50 },
    )
  })
})
