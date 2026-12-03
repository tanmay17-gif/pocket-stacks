import type { PocketStacksDB, StackRow } from '../data/db'
import { getSetting, setSetting } from '../data/repositories/settingsRepo'
import { loadStack } from '../schema/stack'
import { STARTER_STACKS } from './starterStacks'

/** Key of the Returning_Flag row in the `settings` table. Stored on the device only (REQ-2.5). */
export const RETURNING_FLAG_KEY = 'returningFlag'

export async function hasReturningFlag(db: PocketStacksDB): Promise<boolean> {
  return (await getSetting(db, RETURNING_FLAG_KEY)) !== undefined
}

/** Sets the flag. An existing flag is kept as it is. */
export async function setReturningFlag(db: PocketStacksDB): Promise<void> {
  if (await hasReturningFlag(db)) return
  await setSetting(db, RETURNING_FLAG_KEY, new Date().toISOString())
}

function isUnchangedStarter(row: StackRow): boolean {
  const starter = STARTER_STACKS.find((s) => s.id === row.id)
  if (!starter) return false
  try {
    return JSON.stringify(row.stack) === JSON.stringify(loadStack(starter.module))
  } catch {
    return false
  }
}

/**
 * True when the device already holds data that implies prior use: any Stack other than an
 * unchanged Starter_Stack, any record, any bill or any publication (REQ-2.4).
 */
export function deviceLooksUsed(
  stacks: StackRow[],
  recordCount: number,
  billCount: number,
  publicationCount: number,
): boolean {
  if (recordCount > 0 || billCount > 0 || publicationCount > 0) return true
  return stacks.some((row) => !isUnchangedStarter(row))
}

/**
 * Sets the flag when the device looks used (REQ-2.4). Run once on app start, before the first
 * screen is chosen. Returns the resulting flag state.
 */
export async function ensureReturningFlag(db: PocketStacksDB): Promise<boolean> {
  if (await hasReturningFlag(db)) return true
  const [stacks, records, bills, publications] = await Promise.all([
    db.stacks.toArray(),
    db.records.count(),
    db.bills.count(),
    db.publications.count(),
  ])
  if (!deviceLooksUsed(stacks, records, bills, publications)) return false
  await setReturningFlag(db)
  return true
}
