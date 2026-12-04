/**
 * Pure helpers for the shop editor: price text <-> minor units, draft validation, and the storefront
 * patch (with its inverse) that the editor saves. No floats for money. No DOM, no database.
 */
import type { Patch } from '../data/db'
import { StorefrontSchema, type Product, type Stack, type Storefront } from '../schema/stack'
import { FALLBACK_THEME_ID, LEGACY_THEME_MAP, THEME_REGISTRY } from './theme/themes'

export const MAX_PRODUCTS = 50
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'] as const

export interface ProductDraft {
  id: string
  name: string
  description: string
  /** Price as the owner types it, in major units (for example "120.50"). */
  price: string
  category: string
  emoji: string
  available: boolean
  /** Image_Id of the product photo, if any. Photo bytes live in the Image_Store. */
  imageId?: string
}

export interface ShopDraft {
  shopName: string
  tagline: string
  currency: string
  whatsapp: string
  themeId: string
  /** Image_Id of the shop cover photo, if any. Photo bytes live in the Image_Store. */
  coverImageId?: string
  products: ProductDraft[]
}

export type DraftResult = { ok: true; storefront: Storefront } | { ok: false; errors: string[] }

/** Minor-unit digits for a currency (JPY 0, USD 2), from Intl. Unknown codes use 2. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

/** "120", "120.5" or "120.50" to integer minor units. Returns undefined for anything else. No floats. */
export function parsePrice(text: string, digits: number): number | undefined {
  const t = text.trim().replace(/,/g, '')
  const m = /^(\d{1,9})(?:\.(\d*))?$/.exec(t)
  if (!m) return undefined
  const frac = m[2] ?? ''
  if (frac.length > digits) return undefined
  return Number(m[1] + frac.padEnd(digits, '0'))
}

/** Integer minor units to the text shown in the price box ("120.5" becomes "120.50"). */
export function formatPriceInput(minor: number, digits: number): string {
  if (digits === 0) return String(minor)
  const s = String(minor).padStart(digits + 1, '0')
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`
}

/** Keeps digits only, so "+91 98765-43210" becomes "919876543210". */
export function normalizeWhatsapp(text: string): string {
  return text.replace(/\D/g, '')
}

export function newProductId(existing: readonly { id: string }[]): string {
  const taken = new Set(existing.map((p) => p.id))
  for (;;) {
    const id = `p-${crypto.randomUUID().slice(0, 8)}`
    if (!taken.has(id)) return id
  }
}

/** The shop a stack starts with when the owner has not made one yet. */
export function defaultStorefront(stack: Stack): Storefront {
  return {
    shopName: stack.settings?.shopName?.trim() || stack.name,
    themeId: FALLBACK_THEME_ID,
    currency: stack.settings?.currency ?? 'INR',
    whatsapp: normalizeWhatsapp(stack.settings?.whatsapp ?? ''),
    products: [],
  }
}

export function storefrontToDraft(sf: Storefront): ShopDraft {
  const digits = currencyDigits(sf.currency)
  return {
    shopName: sf.shopName,
    tagline: sf.tagline ?? '',
    currency: sf.currency,
    whatsapp: sf.whatsapp,
    themeId: sf.themeId,
    ...(sf.coverImageId !== undefined ? { coverImageId: sf.coverImageId } : {}),
    products: sf.products.map((p) => ({
      ...(p.imageId !== undefined ? { imageId: p.imageId } : {}),
      id: p.id,
      name: p.name,
      description: p.description,
      price: formatPriceInput(p.priceMinorUnits, digits),
      category: p.category,
      emoji: p.emoji ?? '',
      available: p.available,
    })),
  }
}

/** Validates the draft with plain-English messages, then with the Storefront schema. */
export function draftToStorefront(draft: ShopDraft): DraftResult {
  const errors: string[] = []
  const shopName = draft.shopName.trim()
  if (!shopName) errors.push('Give your shop a name.')
  const currency = draft.currency.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) errors.push('Currency must be a 3-letter code such as INR or USD.')
  const whatsapp = normalizeWhatsapp(draft.whatsapp)
  // Optional: an empty number is fine. A number that is typed must look like a real one.
  if (whatsapp !== '' && (whatsapp.length < 8 || whatsapp.length > 15)) {
    errors.push('Enter your WhatsApp number with country code, for example 919876543210.')
  }
  if (!Object.hasOwn(THEME_REGISTRY, draft.themeId) && !Object.hasOwn(LEGACY_THEME_MAP, draft.themeId)) errors.push('Pick a theme from the list.')
  if (draft.products.length > MAX_PRODUCTS) errors.push(`A shop can have up to ${MAX_PRODUCTS} products.`)

  const digits = currencyDigits(currency)
  const products: Product[] = []
  draft.products.forEach((d, i) => {
    const label = d.name.trim() || `Product ${i + 1}`
    const name = d.name.trim()
    const category = d.category.trim()
    const price = parsePrice(d.price, digits)
    if (!name) errors.push(`${label}: add a name.`)
    if (!category) errors.push(`${label}: add a category.`)
    if (price === undefined) {
      errors.push(
        digits === 0 ? `${label}: price must be a whole number.` : `${label}: price must be a number with up to ${digits} decimals.`,
      )
    }
    if (d.emoji.trim().length > 16) errors.push(`${label}: use a single emoji.`)
    if (name && category && price !== undefined) {
      const product: Product = {
        id: d.id,
        name,
        description: d.description.trim(),
        priceMinorUnits: price,
        category,
        available: d.available,
      }
      // The emoji input is gone, so a save passes the stored value through untouched.
      if (d.emoji.trim()) product.emoji = d.emoji
      if (d.imageId !== undefined) product.imageId = d.imageId
      products.push(product)
    }
  })
  if (errors.length > 0) return { ok: false, errors }

  const candidate: Storefront = { shopName, themeId: draft.themeId, currency, whatsapp, products }
  const tagline = draft.tagline.trim()
  if (tagline) candidate.tagline = tagline
  if (draft.coverImageId !== undefined) candidate.coverImageId = draft.coverImageId
  const parsed = StorefrontSchema.safeParse(candidate)
  if (!parsed.success) return { ok: false, errors: ['Some details are too long or not valid. Shorten them and try again.'] }
  return { ok: true, storefront: parsed.data }
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * The patch that turns `before` into `after`, plus the patch that undoes it. Returns undefined when nothing
 * changed. A change to exactly one existing product becomes `updateProduct`. Everything else is one
 * `setStorefront`, so one Save is one undo step.
 */
export function buildStorefrontPatch(
  before: Storefront | undefined,
  after: Storefront,
): { patch: Patch; inverse: Patch } | undefined {
  if (before && sameJson(before, after)) return undefined
  if (before) {
    const { products: bp, ...bRest } = before
    const { products: ap, ...aRest } = after
    if (sameJson(bRest, aRest) && bp.length === ap.length && bp.every((p, i) => p.id === ap[i]!.id)) {
      const changed = ap.filter((p, i) => !sameJson(p, bp[i]))
      if (changed.length === 1) {
        const next = changed[0]!
        const prev = bp.find((p) => p.id === next.id)!
        return {
          patch: { type: 'updateProduct', productId: next.id, product: next, previous: prev },
          inverse: { type: 'updateProduct', productId: next.id, product: prev, previous: next },
        }
      }
    }
  }
  return {
    patch: { type: 'setStorefront', storefront: after, previous: before },
    inverse: { type: 'setStorefront', storefront: before, previous: after },
  }
}
