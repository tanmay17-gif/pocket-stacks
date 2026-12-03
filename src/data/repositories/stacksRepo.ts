import type { PocketStacksDB, StackRow } from '../db'
import { deleteImagesForStack } from '../../photos/imageStore'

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
  // REQ-10.8: a stack's photos go with it.
  await db.transaction('rw', ['stacks', 'images'], async () => {
    await deleteImagesForStack(db, id)
    await db.stacks.delete(id)
  })
}
