import type { PocketStacksDB, StackRow } from '../data/db'
import { saveStack } from '../data/repositories/stacksRepo'
import { setReturningFlag } from '../landing/returningFlag'
import { IMAGE_KEYS, stripImageIds } from '../photos/stripPhotos'
import { CURRENT_SCHEMA_VERSION } from '../schema/migrations'
import {
  MAX_FORKED_FROM_DEPTH,
  StackSchema,
  type ForkedFrom,
  type Product,
  type Stack,
} from '../schema/stack'

/**
 * The structure-only payload returned by `GET /storefronts/:slug/copy`
 * (Requirement 13.8). A decoded Share_Link Stack is also a valid source.
 */
export interface CopyPayload {
  schemaVersion?: number
  name: string
  version: number
  forkedFrom?: ForkedFrom
  collections: Stack['collections']
  cards: Stack['cards']
  questions: Stack['questions']
  settings?: { currency?: string }
  storefront?: {
    shopName: string
    tagline?: string
    themeId: string
    currency: string
    products: Product[]
  }
}

export type CopySource = Stack | CopyPayload

/** Keeps the first `levels` levels of a forkedFrom chain. */
function limitChain(chain: ForkedFrom | undefined, levels: number): ForkedFrom | undefined {
  if (chain === undefined || levels <= 0) return undefined
  const from = limitChain(chain.from, levels - 1)
  return from === undefined
    ? { name: chain.name, version: chain.version }
    : { name: chain.name, version: chain.version, from }
}

/** Returns `name`, or `name (copy)`, `name (copy 2)`, ... when `name` is taken. */
export function uniqueCopyName(name: string, existing: ReadonlySet<string>): string {
  if (!existing.has(name)) return name
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`
    const candidate = name.slice(0, 500 - suffix.length) + suffix
    if (!existing.has(candidate)) return candidate
  }
}

/**
 * Pure. Builds the private Copy_Stack from a Copy_Source (Requirements 13.8 to 13.13).
 * Keeps structure and Storefront basics only; never touches `source`.
 * Throws (ZodError) when the result is not a valid Stack, before any write.
 */
export function buildCopyStack(
  source: CopySource,
  existingNames: Iterable<string> = [],
): Stack {
  const src = structuredClone(source)

  const forkedFrom: ForkedFrom = {
    name: src.name,
    version: src.version,
    ...(src.forkedFrom !== undefined ? { from: src.forkedFrom } : {}),
  }

  const draft: Record<string, unknown> = {
    schemaVersion: src.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    name: uniqueCopyName(src.name, new Set(existingNames)),
    version: 1,
    forkedFrom: limitChain(forkedFrom, MAX_FORKED_FROM_DEPTH),
    collections: src.collections,
    cards: src.cards,
    questions: src.questions,
  }

  if (src.settings?.currency !== undefined) {
    draft.settings = { currency: src.settings.currency }
  }

  if (src.storefront !== undefined) {
    const sf = src.storefront
    draft.storefront = {
      shopName: sf.shopName,
      ...(sf.tagline !== undefined ? { tagline: sf.tagline } : {}),
      themeId: sf.themeId,
      currency: sf.currency,
      whatsapp: '',
      products: sf.products.map((p) => omitImageKeys(p)),
    }
  }

  // Drop every Image_Id anywhere in the structure (Requirement 13.9).
  return StackSchema.parse(stripImageIds(draft))
}

/** Copies an object without any key named in IMAGE_KEYS. */
function omitImageKeys<T extends object>(o: T): T {
  const keys: readonly string[] = IMAGE_KEYS
  return Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as T
}
/**
 * Builds the Copy_Stack and saves it with one `saveStack` call (Requirement 13.1).
 * Writes no Publication, no records and no version rows, then sets the Returning_Flag.
 * Validation runs first, so a failure writes nothing (Requirement 13.14).
 */
export async function saveCopy(
  db: PocketStacksDB,
  source: CopySource,
): Promise<StackRow> {
  const existing = (await db.stacks.toArray()).map((r) => r.name)
  const stack = buildCopyStack(source, existing)
  const row: StackRow = {
    id: crypto.randomUUID(),
    name: stack.name,
    stack,
    createdAt: new Date().toISOString(),
  }
  await saveStack(db, row)
  await setReturningFlag(db)
  return row
}
