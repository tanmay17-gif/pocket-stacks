import type { PocketStacksDB, StackVersionRow } from '../db'

/** Insert a version row and return its generated id (REQ-1.8). */
export async function addVersion(
  db: PocketStacksDB,
  row: Omit<StackVersionRow, 'id'>,
): Promise<string> {
  // Generate a string id explicitly: the `++id` index would otherwise assign
  // numbers, which contradicts StackVersionRow.id: string.
  const id = crypto.randomUUID()
  await db.stackVersions.add({ ...row, id })
  return id
}

/** All versions for a stack, newest first (by createdAt). */
export async function getVersionsForStack(
  db: PocketStacksDB,
  stackId: string,
): Promise<StackVersionRow[]> {
  const rows = await db.stackVersions.where('stackId').equals(stackId).toArray()
  return rows.sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  )
}

/** The most recent version for a stack, or undefined if none exist. */
export async function getLatestVersion(
  db: PocketStacksDB,
  stackId: string,
): Promise<StackVersionRow | undefined> {
  const rows = await getVersionsForStack(db, stackId)
  return rows[0]
}

export async function deleteVersion(
  db: PocketStacksDB,
  id: string,
): Promise<void> {
  await db.stackVersions.delete(id)
}
