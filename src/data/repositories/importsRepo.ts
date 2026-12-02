import type { ImportRow, PocketStacksDB } from '../db'

// DS-REPO: db is the first parameter so tests can inject a fake-indexeddb
// backed instance (REQ-9.5).

/** Inserts an import row with a generated string id and returns that id. */
export async function insertImport(
  db: PocketStacksDB,
  row: Omit<ImportRow, 'id'>,
): Promise<string> {
  const id = crypto.randomUUID()
  await db.imports.add({ ...row, id })
  return id
}

/** Lists all import rows for a stack. */
export async function listImports(
  db: PocketStacksDB,
  stackId: string,
): Promise<ImportRow[]> {
  return db.imports.where('stackId').equals(stackId).toArray()
}
