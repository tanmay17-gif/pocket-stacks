import type { PocketStacksDB, RecordRow } from '../db'

// DS-REPO: db is the first parameter so tests can inject a fake-indexeddb
// backed instance (REQ-9.5).

/** Inserts a record with a generated string id and returns that id. */
export async function insertRecord(
  db: PocketStacksDB,
  row: Omit<RecordRow, 'id'>,
): Promise<string> {
  const id = crypto.randomUUID()
  await db.records.add({ ...row, id })
  return id
}

/** Replaces the `data` of an existing record. Rejects if the id is unknown. */
export async function updateRecord(
  db: PocketStacksDB,
  id: string,
  data: Record<string, unknown>,
): Promise<void> {
  const updated = await db.records.update(id, { data })
  if (updated === 0) {
    throw new Error(`Record not found: ${id}`)
  }
}

export async function deleteRecord(
  db: PocketStacksDB,
  id: string,
): Promise<void> {
  await db.records.delete(id)
}

/** Lists records for a stack/collection via the [stackId+collectionName] index (REQ-1.7). */
export async function listRecords(
  db: PocketStacksDB,
  stackId: string,
  collectionName: string,
): Promise<RecordRow[]> {
  return db.records
    .where('[stackId+collectionName]')
    .equals([stackId, collectionName])
    .toArray()
}
