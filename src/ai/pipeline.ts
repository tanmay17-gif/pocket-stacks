import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PocketStacksDB } from '../data/db'
import { getStack, saveStack } from '../data/repositories/stacksRepo'
import { applyPatch, applyPatchToStack } from '../data/versionHistory'
import { CardRenderer } from '../engine/CardRenderer'
import type { Navigation } from '../engine/useNavigation'
import { StackSchema, type Stack } from '../schema/stack'
import type { PatchWithInverse } from './validate'

// No eval / new Function / innerHTML with AI output anywhere in this file.

/** Inert navigation used only for smoke-rendering. */
const stubNavigation: Navigation = {
  currentCardId: '',
  goto: () => {},
  back: () => {},
  canGoBack: false,
}

/** Renders every card with no records; throws if any card throws. */
function smokeRenderCards(stack: Stack): void {
  for (const card of stack.cards) {
    renderToStaticMarkup(
      createElement(CardRenderer, {
        card,
        stack,
        navigation: stubNavigation,
        records: [],
        setRecords: () => {},
      }),
    )
  }
}

/**
 * Applies AI patches to a stack. All patches are applied to a deep copy and
 * schema-validated and smoke-rendered first; the DB is written only if every
 * check passes, one `applyPatch` call (one stackVersions row) per patch.
 * Any failure before the first write throws and leaves the DB untouched.
 */
export async function applyAIPatch(
  stackId: string,
  patches: PatchWithInverse[],
  db: PocketStacksDB,
): Promise<void> {
  const row = await getStack(db, stackId)
  if (!row) throw new Error(`Stack not found: ${stackId}`)

  let working: Stack = structuredClone(row.stack)
  for (const p of patches) {
    working = applyPatchToStack(working, p)
  }

  const validated = StackSchema.parse(working)
  smokeRenderCards(validated)

  for (const p of patches) {
    await applyPatch(stackId, p, p.inverse, db)
  }
}

/**
 * Validates and smoke-renders an AI-generated stack, then saves it under a
 * fresh id and returns that id. Throws before any write if validation or
 * rendering fails.
 */
export async function createStackFromAI(
  result: unknown,
  db: PocketStacksDB,
): Promise<string> {
  const stack = StackSchema.parse(result)
  smokeRenderCards(stack)

  // nanoid is not a direct dependency; the repos use crypto.randomUUID().
  const id = crypto.randomUUID()
  await saveStack(db, {
    id,
    name: stack.name,
    stack,
    createdAt: new Date().toISOString(),
  })
  return id
}
