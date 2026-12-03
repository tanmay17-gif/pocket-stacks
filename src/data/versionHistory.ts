import { StackSchema, type Stack } from '../schema/stack'
import type { Patch, PocketStacksDB } from './db'
import {
  addVersion,
  deleteVersion,
  getLatestVersion,
  getVersionsForStack,
} from './repositories/stackVersionsRepo'
import { getStack, saveStack } from './repositories/stacksRepo'
import { garbageCollectUnreferencedImages } from '../photos/imageStore'

/** REQ-10.6/10.7: best-effort cleanup after the history changed. A failure here
 *  (e.g. storage error) must not undo an already-committed edit. */
async function collectGarbage(db: PocketStacksDB, stackId: string): Promise<void> {
  try {
    await garbageCollectUnreferencedImages(db, stackId)
  } catch {
    // Unreferenced rows are harmless and are collected on the next change.
  }
}

// ── DS-HIST: pure patch application (REQ-5.1, REQ-5.2) ───────────────────────

function collectionOf(stack: Stack, name: string): Stack['collections'][string] {
  const collection = stack.collections[name]
  if (!collection) throw new Error(`Collection not found: ${name}`)
  return collection
}

function cardOf(stack: Stack, id: string): Stack['cards'][number] {
  const card = stack.cards.find((c) => c.id === id)
  if (!card) throw new Error(`Card not found: ${id}`)
  return card
}

function fieldIndex(
  collection: Stack['collections'][string],
  fieldName: string,
): number {
  const i = collection.fields.findIndex((f) => f.name === fieldName)
  if (i < 0) throw new Error(`Field not found: ${fieldName}`)
  return i
}

/**
 * Returns a new Stack with `patch` applied. The input is deep-copied and never
 * mutated. Throws Error if the patch's target does not exist; the result is not
 * schema-validated (callers run StackSchema.parse on it).
 */
export function applyPatchToStack(stack: Stack, patch: Patch): Stack {
  const copy = structuredClone(stack)

  switch (patch.type) {
    case 'addField': {
      const collection = collectionOf(copy, patch.collectionName)
      collection.fields.push(patch.field)
      break
    }
    case 'removeField': {
      const collection = collectionOf(copy, patch.collectionName)
      collection.fields.splice(fieldIndex(collection, patch.fieldName), 1)
      break
    }
    case 'renameCard': {
      cardOf(copy, patch.cardId).title = patch.newTitle
      break
    }
    case 'addComponent': {
      cardOf(copy, patch.cardId).components.push(patch.component)
      break
    }
    case 'removeComponent': {
      const card = cardOf(copy, patch.cardId)
      if (
        !Number.isInteger(patch.componentIndex) ||
        patch.componentIndex < 0 ||
        patch.componentIndex >= card.components.length
      ) {
        throw new Error(`Component index out of range: ${patch.componentIndex}`)
      }
      card.components.splice(patch.componentIndex, 1)
      break
    }
    case 'updateComponent': {
      const card = cardOf(copy, patch.cardId)
      if (
        !Number.isInteger(patch.componentIndex) ||
        patch.componentIndex < 0 ||
        patch.componentIndex >= card.components.length
      ) {
        throw new Error(`Component index out of range: ${patch.componentIndex}`)
      }
      card.components[patch.componentIndex] = patch.component
      break
    }
    case 'setFormula': {
      const collection = collectionOf(copy, patch.collectionName)
      const field = collection.fields[fieldIndex(collection, patch.fieldName)]
      if (!field || field.type !== 'formula') {
        throw new Error(`Field is not a formula: ${patch.fieldName}`)
      }
      field.expr = patch.expr
      break
    }
    case 'addQuestion': {
      copy.questions.push(patch.question)
      break
    }
    case 'removeQuestion': {
      const i = copy.questions.findIndex((q) => q.id === patch.questionId)
      if (i < 0) throw new Error(`Question not found: ${patch.questionId}`)
      copy.questions.splice(i, 1)
      break
    }
    case 'setStorefront': {
      if (patch.storefront === undefined) delete copy.storefront
      else copy.storefront = patch.storefront
      break
    }
    case 'updateProduct': {
      const products = copy.storefront?.products
      const i = products?.findIndex((p) => p.id === patch.productId) ?? -1
      if (!products || i < 0) {
        throw new Error(`Product not found: ${patch.productId}`)
      }
      products[i] = patch.product
      break
    }
    default: {
      const exhaustive: never = patch
      throw new Error(`Unknown patch: ${JSON.stringify(exhaustive)}`)
    }
  }

  return copy
}

/**
 * Applies `patch` to the stored stack, validates the result, and atomically
 * writes the updated stacks row plus a new stackVersions row (REQ-5.1).
 * On a ZodError (or any failure) the transaction aborts, the stacks row is
 * left unchanged, and the error is re-thrown (REQ-5.6).
 */
export async function applyPatch(
  stackId: string,
  patch: Patch,
  inversePatch: Patch,
  db: PocketStacksDB,
): Promise<void> {
  await db.transaction('rw', ['stacks', 'stackVersions'], async () => {
    const row = await getStack(db, stackId)
    if (!row) throw new Error(`Stack not found: ${stackId}`)

    const updated = StackSchema.parse(applyPatchToStack(row.stack, patch))
    const now = new Date().toISOString()

    await addVersion(db, { stackId, patch, inversePatch, createdAt: now })
    await saveStack(db, { ...row, stack: updated })
  })
  await collectGarbage(db, stackId)
}

/**
 * Reverts the most recent patch for a stack (REQ-5.2, REQ-5.3). Applies the
 * latest version's inversePatch to a deep copy, validates it, then atomically
 * saves the stack and deletes that version row. Returns without error when no
 * version exists. On failure the transaction aborts and the error is re-thrown.
 */
export async function undoLastPatch(
  stackId: string,
  db: PocketStacksDB,
): Promise<void> {
  await db.transaction('rw', ['stacks', 'stackVersions'], async () => {
    const latest = await getLatestVersion(db, stackId)
    if (!latest) return

    const row = await getStack(db, stackId)
    if (!row) throw new Error(`Stack not found: ${stackId}`)

    const reverted = StackSchema.parse(
      applyPatchToStack(row.stack, latest.inversePatch),
    )

    await saveStack(db, { ...row, stack: reverted })
    await deleteVersion(db, latest.id)
  })
  await collectGarbage(db, stackId)
}

/**
 * Restores a stack to the state at `targetVersionId` (REQ-5.5). Applies the
 * inverse patches of every version newer than the target, newest first, to a
 * deep copy, validates the result, then atomically saves the stack and
 * bulk-deletes the applied version rows. The target version row itself is
 * kept, and its own patch stays applied. Throws if the target is not found
 * for this stack; on any failure the transaction aborts and nothing changes.
 */
export async function restoreToVersion(
  stackId: string,
  targetVersionId: string,
  db: PocketStacksDB,
): Promise<void> {
  await db.transaction('rw', ['stacks', 'stackVersions'], async () => {
    const versions = await getVersionsForStack(db, stackId) // newest first
    const targetIndex = versions.findIndex((v) => v.id === targetVersionId)
    if (targetIndex < 0) throw new Error(`Version not found: ${targetVersionId}`)

    const newer = versions.slice(0, targetIndex)
    if (newer.length === 0) return

    const row = await getStack(db, stackId)
    if (!row) throw new Error(`Stack not found: ${stackId}`)

    let current: Stack = row.stack
    for (const version of newer) {
      current = applyPatchToStack(current, version.inversePatch)
    }
    const restored = StackSchema.parse(current)

    await saveStack(db, { ...row, stack: restored })
    await db.stackVersions.bulkDelete(newer.map((v) => v.id))
  })
  await collectGarbage(db, stackId)
}
