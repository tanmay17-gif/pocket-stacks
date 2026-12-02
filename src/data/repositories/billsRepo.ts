import type { BillRow, PocketStacksDB } from '../db'

// DS-REPO: db is the first parameter so tests can inject a fake-indexeddb
// backed instance (REQ-9.5).

/** Inserts a bill with a generated string id and returns that id. */
export async function insertBill(
  db: PocketStacksDB,
  row: Omit<BillRow, 'id'>,
): Promise<string> {
  const id = crypto.randomUUID()
  await db.bills.add({ ...row, id })
  return id
}

/** Lists all bills for a stack. */
export async function listBills(
  db: PocketStacksDB,
  stackId: string,
): Promise<BillRow[]> {
  return db.bills.where('stackId').equals(stackId).toArray()
}

export async function deleteBill(
  db: PocketStacksDB,
  id: string,
): Promise<void> {
  await db.bills.delete(id)
}
