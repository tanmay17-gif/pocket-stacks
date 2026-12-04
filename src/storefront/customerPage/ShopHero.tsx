import { useState } from 'react'
import { DrawnPattern } from '../../art/DrawnPattern.tsx'
import { ShopScene } from '../../art/ShopScene.tsx'
import type { Product, Storefront } from '../../schema/stack'
import { DevelopImage } from './DevelopImage'
import { formatMinorUnits } from './formatMoney'
import { useApiPhotoSrc, useCoverPhotoSrc } from './photoSrc'
import type { PhotoSource } from './ProductCard'

const MAX_TILES = 3

/** Products whose photos fill the hero when there is no cover: available ones that hold a photo. */
export function heroProducts(products: readonly Product[]): Product[] {
  return products.filter((p) => p.available && p.imageId !== undefined).slice(0, MAX_TILES)
}

/** Lowest price a customer can order right now, or undefined when nothing is available. */
export function lowestPrice(products: readonly Product[]): number | undefined {
  const prices = products.filter((p) => p.available).map((p) => p.priceMinorUnits)
  return prices.length > 0 ? Math.min(...prices) : undefined
}

/** One product photo in the hero. With no loadable photo it shows a Drawn_Pattern from the product name. */
function HeroTile({
  product,
  photo,
  hold,
  reducedMotion,
}: {
  product: Product
  photo: PhotoSource
  hold?: boolean
  reducedMotion?: boolean
}) {
  const apiSrc = useApiPhotoSrc(photo.kind === 'api' ? photo.slug : undefined, product.imageId)
  const src = photo.kind === 'local' ? photo.resolve(product) : apiSrc
  const [failedSrc, setFailedSrc] = useState<string | undefined>(undefined)
  return (
    <span className="ps-hero__tile">
      {src && src !== failedSrc ? (
        <DevelopImage
          photoId={product.imageId}
          className="ps-hero__photo"
          src={src}
          alt={product.name}
          hold={hold}
          reducedMotion={reducedMotion}
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <DrawnPattern seed={product.name} className="ps-hero__pattern" />
      )}
    </span>
  )
}

/** The first screen of every shop: name, promise, one main action and the shop's picture. */
export function ShopHero({
  storefront,
  photo,
  embedded,
  onOrder,
  hold,
  reducedMotion,
}: {
  storefront: Storefront
  photo: PhotoSource
  embedded: boolean
  onOrder: () => void
  hold?: boolean
  reducedMotion?: boolean
}) {
  const apiCover = useCoverPhotoSrc(photo.kind === 'api' ? photo.slug : undefined, storefront.coverImageId)
  const coverSrc =
    storefront.coverImageId === undefined
      ? undefined
      : photo.kind === 'local'
        ? photo.resolveCover?.(storefront.coverImageId)
        : apiCover
  const [failedCover, setFailedCover] = useState<string | undefined>(undefined)
  const showCover = coverSrc !== undefined && coverSrc !== '' && coverSrc !== failedCover
  const tiles = showCover ? [] : heroProducts(storefront.products)
  const from = lowestPrice(storefront.products)
  const art = showCover ? 'cover' : tiles.length > 0 ? 'collage' : 'scene'
  const count = art === 'collage' ? tiles.length : 1
  const categories = [...new Set(storefront.products.map((p) => p.category))]
  const heading = embedded ? (
    <h3 className="ps-title">{storefront.shopName}</h3>
  ) : (
    <h1>{storefront.shopName}</h1>
  )
  return (
    <header className={embedded ? 'ps-header ps-hero ps-hero--embedded' : 'ps-header ps-hero'} data-art={art}>
      <div className="ps-hero__inner">
        <div className="ps-hero__art" data-count={count}>
          {art === 'cover' && coverSrc !== undefined ? (
            <span className="ps-hero__tile">
              <DevelopImage
                photoId={storefront.coverImageId}
                className="ps-hero__photo"
                src={coverSrc}
                alt={storefront.shopName}
                hold={hold}
                reducedMotion={reducedMotion}
                onError={() => setFailedCover(coverSrc)}
              />
            </span>
          ) : art === 'collage' ? (
            tiles.map((p) => <HeroTile key={p.id} product={p} photo={photo} hold={hold} reducedMotion={reducedMotion} />)
          ) : (
            <>
              <div className="ps-hero__sign">{heading}</div>
              <ShopScene shopName={storefront.shopName} categories={categories} className="ps-hero__scene" />
            </>
          )}
        </div>
        <div className="ps-hero__text">
          {art !== 'scene' && heading}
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
      </div>
    </header>
  )
}
