import { useEffect, useMemo, useState } from 'react'
import type { PocketStacksDB } from '../data/db'
import { getImage } from '../photos/imageStore'
import type { Storefront } from '../schema/stack'
import type { CartLine } from '../storefront/customerPage/cart'
import { StorefrontView } from '../storefront/customerPage/StorefrontView'
import { ThemedRoot } from '../storefront/customerPage/ThemedRoot'
import { draftToStorefront, type ShopDraft } from '../storefront/shopEditor'

/**
 * Builds the storefront the preview shows from an unsaved draft. A draft that is not yet valid (blank name,
 * half-filled product) still previews: unusable products are skipped and blank fields get placeholders.
 */
export function draftToPreviewStorefront(draft: ShopDraft): Storefront {
  const full = draftToStorefront(draft)
  if (full.ok) return full.storefront
  const usable = draft.products.filter((p) => draftToStorefront({ ...draft, shopName: 'x', whatsapp: '00000000', products: [p] }).ok)
  const lenient = draftToStorefront({
    ...draft,
    shopName: draft.shopName.trim() || 'Your shop',
    whatsapp: '00000000',
    currency: /^[A-Za-z]{3}$/.test(draft.currency.trim()) ? draft.currency : 'INR',
    products: usable,
  })
  if (lenient.ok) return lenient.storefront
  return { shopName: draft.shopName.trim() || 'Your shop', themeId: draft.themeId, currency: 'INR', whatsapp: '00000000', products: [] }
}

const EMPTY: ReadonlyMap<string, string> = new Map()

/** Object URLs for the photos the draft's products point at, read from the on-device Image_Store only. */
export function useLocalPhotoUrls(db: PocketStacksDB | undefined, imageIds: readonly string[]): ReadonlyMap<string, string> {
  const key = imageIds.join(',')
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    if (!db || key === '') return
    let cancelled = false
    const made: string[] = []
    void (async () => {
      const next = new Map<string, string>()
      for (const id of key.split(',')) {
        try {
          const row = await getImage(db, id)
          if (row) {
            const url = URL.createObjectURL(row.blob)
            made.push(url)
            next.set(id, url)
          }
        } catch {
          // A missing or unreadable photo falls back to the Drawn_Pattern.
        }
      }
      if (cancelled) made.forEach((u) => URL.revokeObjectURL(u))
      else setUrls(next)
    })()
    return () => {
      cancelled = true
      made.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [db, key])
  return key === '' ? EMPTY : urls
}

/**
 * The real Customer_Page header and product cards, themed with `themeId` and filled with the unsaved draft.
 * Variables are applied to this container only (ThemedRoot), so the editor keeps the Classic_Style. The box
 * scrolls inside the sheet and never scrolls sideways. It reads state only and makes no network request.
 */
export function ThemePreview({
  themeId,
  draft,
  photos,
}: {
  themeId: string
  draft: Storefront
  /** Image_Id to local blob:/data: address. */
  photos?: ReadonlyMap<string, string>
}) {
  const [cart, setCart] = useState<CartLine[]>([])
  const photo = useMemo(
    () => ({
      kind: 'local' as const,
      /** Resolves a product, or `{ imageId: coverImageId }` for the cover. */
      resolve: (product: { imageId?: string }) => (product.imageId === undefined ? undefined : photos?.get(product.imageId)),
    }),
    [photos],
  )
  return (
    <div
      role="region"
      aria-label="Theme preview"
      data-theme-preview=""
      style={{ maxWidth: '100%', maxHeight: 360, overflowX: 'hidden', overflowY: 'auto', border: '2px solid #000', WebkitOverflowScrolling: 'touch' }}
    >
      <ThemedRoot themeId={themeId}>
        <div className="ps-page">
          <StorefrontView storefront={{ ...draft, themeId }} cart={cart} onCartChange={setCart} photo={photo} />
        </div>
      </ThemedRoot>
    </div>
  )
}
