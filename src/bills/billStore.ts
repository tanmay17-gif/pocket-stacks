import type { PocketStacksDB } from '../data/db'
import { insertBill } from '../data/repositories/billsRepo'
import { BillDataSchema, type BillData } from './types'

// DS-STORE: validate first, then write. Values are plain primitives stored
// through Dexie; nothing is evaluated or injected into the DOM (REQ-10.1).

/**
 * Validates and stores a bill, returning the new row id.
 * A ZodError is re-thrown before any DB access (REQ-7.3, 7.4); an IndexedDB
 * write failure is re-thrown unchanged (REQ-7.5).
 */
export async function storeBill(
  billData: BillData,
  stackId: string,
  db: PocketStacksDB,
): Promise<string> {
  const parsed = BillDataSchema.parse(billData)
  return insertBill(db, {
    stackId,
    data: parsed as unknown as Record<string, unknown>,
    createdAt: new Date().toISOString(),
  })
}
