import type { Product, Storefront } from '../../schema/stack'
import { formatMinorUnits } from './formatMoney'
import { useApiPhotoSrc } from './photoSrc'
import type { PhotoSource } from './ProductCard'
import { useState } from 'react'

const MAX_TILES = 3

/** Products pictured in the hero: available ones, real photos first, then emoji. */
export function heroProducts(products: readonly Product[]): Product[] {
  const open = products.filter((p) => p.available)
  const photos = open.filter((p) => p.imageId !== undefined)
  const seen = new Set<string>()
  const emoji = open.filter((p) => {
    if (p.imageId !== undefined || !p.emoji || seen.has(p.emoji)) return false
    seen.add(p.emoji)
    return true
  })
  return [...photos, ...emoji].slice(0, MAX_TILES)
}

/** Lowest price a customer can order right now, or undefined when nothing is available. */
export function lowestPrice(products: readonly Product[]): number | undefined {
  const prices = products.filter((p) => p.available).map((p) => p.priceMinorUnits)
  return prices.length > 0 ? Math.min(...prices) : undefined
}

function HeroTile({ product, photo }: { product: Product; photo: PhotoSource }) {
  const apiSrc = useApiPhotoSrc(photo.kind === 'api' ? photo.slug : undefined, product.imageId)
  const src = photo.kind === 'local' ? photo.resolve(product) : apiSrc
  const [failedSrc, setFailedSrc] = useState<string | undefined>(undefined)
  return (
    <span className="ps-hero__tile">
      {product.imageId !== undefined && src && src !== failedSrc ? (
        <img className="ps-hero__photo" src={src} alt={product.name} onError={() => setFailedSrc(src)} />
      ) : (
        <span className="ps-hero__emoji">{product.emoji ?? ''}</span>
      )}
    </span>
  )
}

/** The first screen of every shop: name, promise, one main action and the owner's own products. */
export function ShopHero({
  storefront,
  photo,
  embedded,
  onOrder,
}: {
  storefront: Storefront
  photo: PhotoSource
  embedded: boolean
  onOrder: () => void
}) {
  const tiles = heroProducts(storefront.products)
  const from = lowestPrice(storefront.products)
  return (
    <header className="ps-header ps-hero">
      <div className="ps-hero__inner">
        <div className="ps-hero__text">
          {embedded ? (
            <h3 className="ps-title">{storefront.shopName}</h3>
          ) : (
            <h1>{storefront.shopName}</h1>
          )}
          {storefront.tagline && <p className="ps-tagline">{storefront.tagline}</p>}
          {from !== undefined && (
            <p className="ps-hero__actions">
              <button type="button" className="ps-btn ps-hero__cta" onClick={onOrder}>
                Order now
              </button>
              <span>From {formatMinorUnits(from, storefront.currency)}</span>
            </p>
          )}
        </div>
        {tiles.length > 0 && (
          <div className="ps-hero__art" data-count={tiles.length} aria-hidden="true">
            {tiles.map((p) => (
              <HeroTile key={p.id} product={p} photo={photo} />
            ))}
          </div>
        )}
      </div>
    </header>
  )
}
