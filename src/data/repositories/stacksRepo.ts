import type { PocketStacksDB, StackRow } from '../db'

export async function getStack(
  db: PocketStacksDB,
  id: string,
): Promise<StackRow | undefined> {
  return db.stacks.get(id)
}

export async function listStacks(db: PocketStacksDB): Promise<StackRow[]> {
  return db.stacks.toArray()
}

/** Insert or replace the stack row with the same id. */
export async function saveStack(
  db: PocketStacksDB,
  row: StackRow,
): Promise<void> {
  await db.stacks.put(row)
}

export async function deleteStack(
  db: PocketStacksDB,
  id: string,
): Promise<void> {
  await db.stacks.delete(id)
}
