import type { ActionContext } from '../engine/actions'
import type { ButtonAction, Stack } from '../schema/stack'
import type { PocketStacksDB } from './db'
import {
  deleteRecord,
  insertRecord,
  updateRecord,
} from './repositories/recordsRepo'
import { getStack } from './repositories/stacksRepo'

// DS-ACT: No eval, new Function, innerHTML or dangerouslySetInnerHTML here.
// Record data is only ever passed through Dexie as plain objects (REQ-9.1).

/** Card-engine ActionContext extended with the data layer handles. */
export interface DataActionContext extends ActionContext {
  db: PocketStacksDB
  stackId: string
}

/**
 * Returns a copy of `record` where every value of a `money` field in
 * `collection` is an integer (REQ-2.9, REQ-9.4). Empty/missing values are left
 * alone. Throws a plain-English Error for values that are not finite numbers.
 */
export function coerceMoneyFields(
  stack: Stack,
  collectionName: string,
  record: Record<string, unknown>,
): Record<string, unknown> {
  const fields = stack.collections[collectionName]?.fields ?? []
  const out: Record<string, unknown> = { ...record }
  for (const field of fields) {
    if (field.type !== 'money') continue
    const value = out[field.name]
    if (value === undefined || value === null || value === '') continue
    const n = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(n)) {
      throw new Error(`"${field.name}" must be a valid amount.`)
    }
    out[field.name] = Math.round(n)
  }
  return out
}

export async function handleSave(
  action: Extract<ButtonAction, { type: 'save' }>,
  record: Record<string, unknown>,
  stackId: string,
  db: PocketStacksDB,
): Promise<void> {
  const row = await getStack(db, stackId)
  if (!row || !(action.collection in row.stack.collections)) {
    console.warn(
      `save: collection "${action.collection}" does not exist; nothing saved.`,
    )
    return
  }
  const data = coerceMoneyFields(row.stack, action.collection, record)
  try {
    await insertRecord(db, {
      stackId,
      collectionName: action.collection,
      data,
      createdAt: new Date().toISOString(),
    })
  } catch (e) {
    console.error('save failed', e)
    throw new Error('Could not save. Your data was not changed.')
  }
}

export async function handleUpdate(
  action: Extract<ButtonAction, { type: 'update' }>,
  record: Record<string, unknown>,
  stackId: string,
  db: PocketStacksDB,
): Promise<void> {
  const existing = await db.records.get(action.id)
  if (
    !existing ||
    existing.stackId !== stackId ||
    existing.collectionName !== action.collection
  ) {
    console.warn(`update: record "${action.id}" not found; nothing updated.`)
    return
  }
  const row = await getStack(db, stackId)
  const data = row
    ? coerceMoneyFields(row.stack, action.collection, record)
    : { ...record }
  try {
    await updateRecord(db, action.id, data)
  } catch (e) {
    console.error('update failed', e)
    throw new Error('Could not update. Your data was not changed.')
  }
}

export async function handleDelete(
  action: Extract<ButtonAction, { type: 'delete' }>,
  stackId: string,
  db: PocketStacksDB,
): Promise<void> {
  const existing = await db.records.get(action.id)
  if (
    !existing ||
    existing.stackId !== stackId ||
    existing.collectionName !== action.collection
  ) {
    console.warn(`delete: record "${action.id}" not found; nothing deleted.`)
    return
  }
  try {
    await deleteRecord(db, action.id)
  } catch (e) {
    console.error('delete failed', e)
    throw new Error('Could not delete. Your data was not changed.')
  }
}

/**
 * Pure: returns a new object with `action.field` set to `action.value`.
 * Does not mutate `record` and never touches the database (REQ-2.4).
 */
export function handleSet(
  action: Extract<ButtonAction, { type: 'set' }>,
  record: Record<string, unknown>,
): Record<string, unknown> {
  return { ...record, [action.field]: action.value }
}
