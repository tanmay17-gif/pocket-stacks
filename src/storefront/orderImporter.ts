// Order_Importer: copies storefront Orders into Local_Records (REQ-7.1 to 7.9).
// Each Order is validated with Zod, imported once per orderId, marked unpaid, and a
// cancelled Order marks its record cancelled. A missing receiving collection is created
// in a new Stack version (stack.version + 1).

import type { PocketStacksDB, RecordRow, StackRow } from '../data/db'
import { getStack, saveStack } from '../data/repositories/stacksRepo'
import { StackSchema, type Field, type Stack } from '../schema/stack'
import { OrderSchema, type Order } from './api/contract'

/** Name of the collection that receives imported Orders. */
export const ORDERS_COLLECTION = 'orders'

/**
 * Fields the importer writes. `total` is in Minor_Units (REQ-5.3). `paid` and `cancelled`
 * are what the dashboard and the "who owes me" question read (REQ-7.5 to 7.7).
 */
export const ORDERS_COLLECTION_FIELDS: Field[] = [
  { type: 'text', name: 'orderId', label: 'Order id' },
  { type: 'text', name: 'customerName', label: 'Customer' },
  { type: 'text', name: 'phone', label: 'Phone' },
  { type: 'text', name: 'address', label: 'Address' },
  { type: 'text', name: 'note', label: 'Note' },
  { type: 'text', name: 'items', label: 'Items' },
  { type: 'money', name: 'total', label: 'Total' },
  { type: 'text', name: 'status', label: 'Status' },
  { type: 'date', name: 'date', label: 'Date' },
  { type: 'checkbox', name: 'paid', label: 'Paid' },
  { type: 'checkbox', name: 'cancelled', label: 'Cancelled' },
]

const MAX_COLLECTIONS = 10

/**
 * Pure: returns a Stack that has the receiving collection with every field the importer
 * writes. `changed` is false (and the same Stack is returned) when nothing was missing;
 * otherwise `version` increases by one (REQ-7.8).
 */
export function ensureOrdersCollection(stack: Stack): {
  stack: Stack
  collectionName: string
  changed: boolean
} {
  const existing = stack.collections[ORDERS_COLLECTION]
  if (existing) {
    const have = new Set(existing.fields.map((f) => f.name))
    const missing = ORDERS_COLLECTION_FIELDS.filter((f) => !have.has(f.name))
    if (missing.length === 0) {
      return { stack, collectionName: ORDERS_COLLECTION, changed: false }
    }
    const next = structuredClone(stack)
    const target = next.collections[ORDERS_COLLECTION]
    if (!target) throw new Error('unreachable')
    target.fields.push(...structuredClone(missing))
    next.version = stack.version + 1
    return { stack: next, collectionName: ORDERS_COLLECTION, changed: true }
  }
  if (Object.keys(stack.collections).length >= MAX_COLLECTIONS) {
    throw new Error('This app already has 10 collections, so orders cannot be received.')
  }
  const next = structuredClone(stack)
  next.collections[ORDERS_COLLECTION] = { fields: structuredClone(ORDERS_COLLECTION_FIELDS) }
  next.version = stack.version + 1
  return { stack: next, collectionName: ORDERS_COLLECTION, changed: true }
}

function summarizeLines(order: Order): string {
  return order.lines.map((l) => `${l.quantity} x ${l.name}`).join(', ')
}

function recordData(order: Order): Record<string, unknown> {
  const cancelled = order.status === 'cancelled'
  return {
    orderId: order.orderId,
    customerName: order.customerName,
    phone: order.phone,
    address: order.address ?? '',
    note: order.note ?? '',
    items: summarizeLines(order),
    total: order.totalMinorUnits,
    status: order.status,
    date: order.createdAt.slice(0, 10),
    paid: false,
    cancelled,
  }
}

/**
 * Imports Orders as Local_Records of stack `stackId`. Orders that fail validation are
 * skipped (REQ-7.9). An Order already imported keeps its record, and only the record's
 * status (and the cancelled mark) follows the order (REQ-7.3, 7.7). Safe to call repeatedly with
 * the same Orders (REQ-7.4).
 */
export async function importOrders(
  orders: Order[],
  stackId: string,
  db: PocketStacksDB,
): Promise<void> {
  const valid: Order[] = []
  for (const raw of orders) {
    const parsed = OrderSchema.safeParse(raw)
    if (parsed.success) valid.push(parsed.data)
  }
  if (valid.length === 0) return

  await db.transaction('rw', ['stacks', 'records'], async () => {
    const row: StackRow | undefined = await getStack(db, stackId)
    if (!row) throw new Error(`Stack not found: ${stackId}`)

    const ensured = ensureOrdersCollection(row.stack)
    if (ensured.changed) {
      await saveStack(db, { ...row, stack: StackSchema.parse(ensured.stack) })
    }

    const existing = await db.records
      .where('[stackId+collectionName]')
      .equals([stackId, ensured.collectionName])
      .toArray()
    const byOrderId = new Map<string, RecordRow>()
    for (const rec of existing) {
      const id = rec.data['orderId']
      if (typeof id === 'string') byOrderId.set(id, rec)
    }

    for (const order of valid) {
      const found = byOrderId.get(order.orderId)
      if (found) {
        // Keep the record's status in step with the order, so an order that was accepted, made ready or
        // delivered no longer counts as new. Nothing else the owner edited (paid, notes) is touched.
        const cancelled = found.data['cancelled'] === true || order.status === 'cancelled'
        if (found.data['status'] !== order.status || found.data['cancelled'] !== cancelled) {
          await db.records.update(found.id, {
            data: { ...found.data, status: order.status, cancelled },
          })
        }
        continue
      }
      const rec: RecordRow = {
        id: crypto.randomUUID(),
        stackId,
        collectionName: ensured.collectionName,
        data: recordData(order),
        createdAt: new Date().toISOString(),
      }
      await db.records.add(rec)
      byOrderId.set(order.orderId, rec)
    }
  })
}
