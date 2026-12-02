// Publisher: summary shown before publishing, and the confirmed publish, update and
// unpublish operations. Nothing is sent until a confirm* function is called, and only the
// Storefront section of the Stack is ever sent (REQ-2.5, 2.13). Slug and Owner_Token are
// stored only in the Dexie `publications` table (REQ-3.2).

import type { PocketStacksDB } from '../data/db'
import type { Product, Stack, Storefront } from '../schema/stack'
import { publish, unpublish, updateStorefront } from './api/storefrontClient'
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

export class NoWhatsappError extends Error {
  constructor() {
    super('Add your WhatsApp number in SHOP before publishing. Customers send their orders to it.')
    this.name = 'NoWhatsappError'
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
  /** Statement that the WhatsApp number becomes visible to customers (REQ-2.3). */
  whatsappNotice: string
}

export const LOCAL_RECORDS_NOTICE =
  'Your records, bills and backups are not published. They stay on this device.'
export const WHATSAPP_NOTICE = 'Your WhatsApp number will be visible to customers.'

/** Pure: what the owner sees before confirming. Sends nothing (REQ-2.1 to 2.3). */
export function buildPublishSummary(storefront: Storefront): PublishSummary {
  return {
    shopName: storefront.shopName,
    tagline: storefront.tagline,
    whatsapp: storefront.whatsapp,
    currency: storefront.currency,
    products: storefront.products.map((p) => ({ ...p })),
    localRecordsNotice: LOCAL_RECORDS_NOTICE,
    whatsappNotice: WHATSAPP_NOTICE,
  }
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
): Promise<{ slug: string; publicUrl: string }> {
  const storefront = requireStorefront(stack)
  if (hasNoAvailableProducts(storefront)) throw new NoAvailableProductsError()
  if (!storefront.whatsapp.trim()) throw new NoWhatsappError()
  const res = await publish(storefront)
  await savePublication(db, {
    stackId,
    slug: res.slug,
    ownerToken: res.ownerToken,
    publishedAt: new Date().toISOString(),
  })
  return { slug: res.slug, publicUrl: res.publicUrl }
}

/** Sends the changed Storefront with the Owner_Token; the slug stays the same (REQ-2.10). */
export async function confirmUpdate(
  stack: Stack,
  db: PocketStacksDB,
  stackId: string,
): Promise<void> {
  const storefront = requireStorefront(stack)
  const publication = await getPublication(db, stackId)
  if (!publication) throw new NotPublishedError()
  await updateStorefront(publication.slug, publication.ownerToken, storefront)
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
