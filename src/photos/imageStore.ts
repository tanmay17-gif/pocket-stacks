import type { ImageRow, PocketStacksDB } from '../data/db'
import { IMAGE_KEYS } from './stripPhotos'

export type { ImageRow }

export type ImageStoreError = {
  kind: 'quota_exceeded' | 'write_failed'
  message: string
}

export type SaveImageResult =
  | { ok: true; id: string }
  | { ok: false; error: ImageStoreError }

/** Image_Id: 16 Web_Crypto random bytes, base64url without padding (22 chars). REQ-10.5 */
export function generateImageId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function isQuotaError(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false
  const err = e as { name?: string; inner?: unknown }
  return (
    err.name === 'QuotaExceededError' ||
    (err.inner !== undefined && err.inner !== e && isQuotaError(err.inner))
  )
}

export function toImageStoreError(e: unknown): ImageStoreError {
  const message = e instanceof Error ? e.message : String(e)
  return { kind: isQuotaError(e) ? 'quota_exceeded' : 'write_failed', message }
}

/**
 * Stores a Photo_Blob as an Image_Row. On any write failure (including quota
 * exceeded) nothing is stored and a typed error is returned (REQ-10.15).
 */
export async function saveImage(
  db: PocketStacksDB,
  stackId: string,
  result: { blob: Blob; width: number; height: number; mimeType: string },
): Promise<SaveImageResult> {
  const id = generateImageId()
  const row: ImageRow = {
    id,
    stackId,
    blob: result.blob,
    mimeType: result.mimeType,
    width: result.width,
    height: result.height,
    byteSize: result.blob.size,
    createdAt: new Date().toISOString(),
  }
  try {
    await db.images.add(row)
    return { ok: true, id }
  } catch (e) {
    return { ok: false, error: toImageStoreError(e) }
  }
}

export async function getImage(
  db: PocketStacksDB,
  imageId: string,
): Promise<ImageRow | undefined> {
  return db.images.get(imageId)
}

export async function deleteImagesForStack(
  db: PocketStacksDB,
  stackId: string,
): Promise<void> {
  await db.images.where('stackId').equals(stackId).delete()
}

/** Collects every string value held under an Image_Id key (`imageId`, `coverImageId`), at any depth. */
function collectImageIds(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) collectImageIds(v, into)
  } else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if ((IMAGE_KEYS as readonly string[]).includes(k) && typeof v === 'string') into.add(v)
      else collectImageIds(v, into)
    }
  }
}

/**
 * Deletes Image_Rows of `stackId` that neither the current stack nor any
 * stackVersions patch/inversePatch references (REQ-10.6, 10.7).
 */
export async function garbageCollectUnreferencedImages(
  db: PocketStacksDB,
  stackId: string,
): Promise<void> {
  await db.transaction('rw', ['stacks', 'stackVersions', 'images'], async () => {
    const referenced = new Set<string>()
    const row = await db.stacks.get(stackId)
    if (row) collectImageIds(row.stack, referenced)
    const versions = await db.stackVersions.where('stackId').equals(stackId).toArray()
    for (const v of versions) {
      collectImageIds(v.patch, referenced)
      collectImageIds(v.inversePatch, referenced)
    }
    const stored = await db.images.where('stackId').equals(stackId).primaryKeys()
    const orphans = stored.filter((id) => !referenced.has(id))
    if (orphans.length > 0) await db.images.bulkDelete(orphans)
  })
}
