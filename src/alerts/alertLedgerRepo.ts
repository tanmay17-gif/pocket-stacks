// Thin wrapper over the alertLedger table: which orders have already raised an alert.
import type { AlertLedgerRow, PocketStacksDB } from '../data/db'

export async function hasAlerted(db: PocketStacksDB, orderId: string): Promise<boolean> {
  return (await db.alertLedger.get(orderId)) !== undefined
}

/** Adds rows; an order already in the ledger keeps its original row. */
export async function addToLedger(db: PocketStacksDB, rows: AlertLedgerRow[]): Promise<Set<string>> {
  const added = new Set<string>()
  await db.transaction('rw', db.alertLedger, async () => {
    for (const row of rows) {
      if ((await db.alertLedger.get(row.orderId)) === undefined) {
        await db.alertLedger.add(row)
        added.add(row.orderId)
      }
    }
  })
  return added
}

export async function ledgerOrderIdsForShop(db: PocketStacksDB, shopId: string): Promise<Set<string>> {
  const rows = await db.alertLedger.where('shopId').equals(shopId).toArray()
  return new Set(rows.map((r) => r.orderId))
}

export async function clearLedgerForShop(db: PocketStacksDB, shopId: string): Promise<void> {
  await db.alertLedger.where('shopId').equals(shopId).delete()
}
