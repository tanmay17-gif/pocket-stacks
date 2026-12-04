// Publisher: summary shown before publishing, and the confirmed publish, update and
// unpublish operations. Nothing is sent until a confirm* function is called, and only the
// Storefront section of the Stack is ever sent (REQ-2.5, 2.13). Slug and Owner_Token are
// stored only in the Dexie `publications` table (REQ-3.2).

import type { PocketStacksDB } from '../data/db'
import type { Product, Stack, Storefront } from '../schema/stack'
import { getOrCreateDeviceToken } from '../ai/deviceToken'
import { getImage } from '../photos/imageStore'
import {
  UnauthorizedError,
  deleteImage,
  publish,
  unpublish,
  updateStorefront,
  uploadImage,
} from './api/storefrontClient'
import { clearPublication, getPublication, savePublication } from './publicationStore'

export class NoAvailableProductsError extends Error {
  constructor() {
    super('Add at least one available product before publishing.')
    this.name = 'NoAvailableProductsError'
  }
}

export class NoStorefrontError extends Error {
  constructor() {
    super('This app has no storefront to publish.')
    this.name = 'NoStorefrontError'
  }
}

export class NotPublishedError extends Error {
  constructor() {
    super('This storefront is not published.')
    this.name = 'NotPublishedError'
  }
}

export interface PublishSummary {
  shopName: string
  tagline: string | undefined
  whatsapp: string
  currency: string
  products: Product[]
  /** Statement that Local_Records are not published (REQ-2.2). */
  localRecordsNotice: string
  /** Statement that the WhatsApp number becomes visible to customers (REQ-2.3). Empty when there is no number. */
  whatsappNotice: string
  /** One entry per distinct photo that becomes public, for thumbnails (REQ-11.1). */
  photosInUsePreview: { imageId: string; productName: string }[]
  /** Statement that product photos become public (REQ-11.2). */
  photoNotice: string
}

export interface PhotoInUse {
  imageId: string
  /** Id of the product that holds the photo; empty for the shop cover photo. */
  productId: string
}

/** `productId` of a PhotoInUse entry that is the shop cover (Requirement 4.6). */
export const COVER_PHOTO_PRODUCT_ID = ''

/** Max photo uploads in flight at once (REQ-11.13). */
export const PHOTO_UPLOAD_CONCURRENCY = 3

export const LOCAL_RECORDS_NOTICE =
  'Your records, bills and backups are not published. They stay on this device.'
export const WHATSAPP_NOTICE = 'Your WhatsApp number will be visible to customers.'
export const PHOTO_NOTICE =
  'Photos of products in your shop become public. They are removed when you close the shop.'

/** Photos held by the cover and by products of the storefront, available or not (REQ-11.5, living-stack 4.6). */
export function photosInUse(storefront: Storefront): PhotoInUse[] {
  const out: PhotoInUse[] = []
  if (storefront.coverImageId) out.push({ imageId: storefront.coverImageId, productId: COVER_PHOTO_PRODUCT_ID })
  for (const p of storefront.products) {
    if (p.imageId) out.push({ imageId: p.imageId, productId: p.id })
  }
  return out
}

/** One entry per distinct Image_Id: a cover and a product that share an id upload and count once (Requirement 4.7). */
function distinctPhotos(storefront: Storefront): PhotoInUse[] {
  const seen = new Set<string>()
  return photosInUse(storefront).filter((p) => !seen.has(p.imageId) && seen.add(p.imageId))
}

/** Pure: what the owner sees before confirming. Sends nothing (REQ-2.1 to 2.3). */
export function buildPublishSummary(storefront: Storefront): PublishSummary {
  return {
    shopName: storefront.shopName,
    tagline: storefront.tagline,
    whatsapp: storefront.whatsapp,
    currency: storefront.currency,
    products: storefront.products.map((p) => ({ ...p })),
    localRecordsNotice: LOCAL_RECORDS_NOTICE,
    // No number, no notice: nothing about WhatsApp becomes visible.
    whatsappNotice: storefront.whatsapp.trim() ? WHATSAPP_NOTICE : '',
    photosInUsePreview: distinctPhotos(storefront).map((ph) => ({
      imageId: ph.imageId,
      productName:
        ph.productId === COVER_PHOTO_PRODUCT_ID
          ? `${storefront.shopName} cover`
          : (storefront.products.find((p) => p.id === ph.productId)?.name ?? ''),
    })),
    photoNotice: PHOTO_NOTICE,
  }
}

export interface PhotoUploadResult {
  /** Image_Ids uploaded by this call. */
  uploadedImageIds: string[]
  failedCount: number
}

/**
 * Uploads the Photos_In_Use that are not in `alreadyUploaded` (REQ-11.4, 11.7, 11.14), at most
 * three at a time. Rows missing from the Image_Store are skipped (REQ-11.11); other per-item
 * failures are counted (REQ-11.9). A 401 stops the run and throws `UnauthorizedError` (REQ-11.10).
 */
export async function uploadPhotosInUse(
  db: PocketStacksDB,
  slug: string,
  ownerToken: string,
  storefront: Storefront,
  alreadyUploaded: ReadonlySet<string>,
): Promise<PhotoUploadResult> {
  const queue = distinctPhotos(storefront).filter((p) => !alreadyUploaded.has(p.imageId))
  const uploaded: string[] = []
  let failedCount = 0
  let unauthorized: UnauthorizedError | undefined
  let next = 0
  const worker = async (): Promise<void> => {
    while (!unauthorized && next < queue.length) {
      const { imageId } = queue[next++]
      try {
        const row = await getImage(db, imageId)
        if (!row) continue
        const bytes = new Uint8Array(await row.blob.arrayBuffer())
        await uploadImage(slug, ownerToken, imageId, bytes, row.mimeType)
        uploaded.push(imageId)
      } catch (e) {
        if (e instanceof UnauthorizedError) unauthorized = e
        else failedCount++
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PHOTO_UPLOAD_CONCURRENCY, queue.length) }, worker))
  if (unauthorized) throw unauthorized
  return { uploadedImageIds: uploaded, failedCount }
}

/** True when no Product is marked available (REQ-2.12). */
export function hasNoAvailableProducts(storefront: Storefront): boolean {
  return !storefront.products.some((p) => p.available)
}

function requireStorefront(stack: Stack): Storefront {
  if (!stack.storefront) throw new NoStorefrontError()
  return stack.storefront
}

/**
 * Publishes `stack.storefront` after the owner confirmed the summary (REQ-2.4).
 * Throws `NoAvailableProductsError` before any request when no product is available.
 * `stackId` is the Dexie key of the stack (the Stack JSON carries no id).
 */
export async function confirmPublish(
  stack: Stack,
  db: PocketStacksDB,
  stackId: string,
): Promise<{ slug: string; publicUrl: string; failedPhotoCount: number }> {
  const storefront = requireStorefront(stack)
  if (hasNoAvailableProducts(storefront)) throw new NoAvailableProductsError()
const res = await publish(storefront, await getOrCreateDeviceToken(db))
  await savePublication(db, {
    stackId,
    slug: res.slug,
    ownerToken: res.ownerToken,
    publishedAt: new Date().toISOString(),
    uploadedImageIds: [],
  })
  // Uploads happen only here, after the owner confirmed (REQ-11.3). A republish after unpublish
  // starts from an empty set, so every photo is sent again.
  const { uploadedImageIds, failedCount } = await uploadPhotosInUse(
    db, res.slug, res.ownerToken, storefront, new Set(),
  )
  await savePublication(db, {
    stackId,
    slug: res.slug,
    ownerToken: res.ownerToken,
    publishedAt: new Date().toISOString(),
    uploadedImageIds,
  })
  return { slug: res.slug, publicUrl: res.publicUrl, failedPhotoCount: failedCount }
}

/** Sends the changed Storefront with the Owner_Token; the slug stays the same (REQ-2.10). */
export async function confirmUpdate(
  stack: Stack,
  db: PocketStacksDB,
  stackId: string,
): Promise<{ failedPhotoCount: number }> {
  const storefront = requireStorefront(stack)
  const publication = await getPublication(db, stackId)
  if (!publication) throw new NotPublishedError()
  const previous = publication.uploadedImageIds ?? []
  const { uploadedImageIds, failedCount } = await uploadPhotosInUse(
    db, publication.slug, publication.ownerToken, storefront, new Set(previous),
  )
  const inUse = new Set(photosInUse(storefront).map((p) => p.imageId))
  const kept = new Set([...previous, ...uploadedImageIds])
  await savePublication(db, { ...publication, uploadedImageIds: [...kept] })
  await updateStorefront(publication.slug, publication.ownerToken, storefront)
  // Remove server photos that no cover and no Product references any more (REQ-11.8, living-stack 4.8). Best effort: an id whose
  // delete fails stays in the record so the next update retries it.
  for (const id of previous) {
    if (inUse.has(id)) continue
    try {
      await deleteImage(publication.slug, publication.ownerToken, id)
      kept.delete(id)
    } catch {
      /* keep id for a later retry */
    }
  }
  await savePublication(db, { ...publication, uploadedImageIds: [...kept] })
  return { failedPhotoCount: failedCount }
}

/** Unpublishes and then forgets the slug and Owner_Token on this device. */
export async function confirmUnpublish(
  _stack: Stack,
  db: PocketStacksDB,
  stackId: string,
): Promise<void> {
  const publication = await getPublication(db, stackId)
  if (!publication) throw new NotPublishedError()
  await unpublish(publication.slug, publication.ownerToken)
  await clearPublication(db, stackId)
}
