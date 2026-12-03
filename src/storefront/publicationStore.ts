// Publication state (slug + Owner_Token) lives only in the Dexie `publications`
// table. It is never part of the Stack JSON, version history, share links,
// forks or AI input (REQ-3.2, 3.14, 3.15, 1.14).

import { z } from 'zod'
import type { PocketStacksDB } from '../data/db'
import type { Stack } from '../schema/stack'

export interface Publication {
  stackId: string
  slug: string
  ownerToken: string
  publishedAt: string
  /** Photos already on the server for this publication (REQ-11.12). Never part of the Stack. */
  uploadedImageIds?: string[]
}

export const PublicationSchema: z.ZodType<Publication> = z.object({
  stackId: z.string().min(1),
  slug: z.string().min(1),
  ownerToken: z.string().min(1),
  publishedAt: z.string(),
  uploadedImageIds: z.array(z.string()).optional(),
})

export function getPublication(
  db: PocketStacksDB,
  stackId: string,
): Promise<Publication | undefined> {
  return db.publications.get(stackId)
}

export async function savePublication(db: PocketStacksDB, p: Publication): Promise<void> {
  await db.publications.put(PublicationSchema.parse(p))
}

export async function clearPublication(db: PocketStacksDB, stackId: string): Promise<void> {
  await db.publications.delete(stackId)
}

const PUBLISH_STATE_KEYS = ['slug', 'ownerToken', 'publishedAt', 'publication', 'publications', 'uploadedImageIds']

/** Returns a copy of the stack without any publish state (defensive; REQ-3.14). */
export function stripPublishState<T extends Stack>(stack: T): T {
  const copy: Record<string, unknown> = { ...stack }
  for (const key of PUBLISH_STATE_KEYS) delete copy[key]
  return copy as T
}
