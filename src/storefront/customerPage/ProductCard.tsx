import { useState } from 'react'
import type { Product } from '../../schema/stack'
import { DrawnPattern } from '../../art/DrawnPattern.tsx'
import { DevelopImage } from './DevelopImage'
import { formatMinorUnits } from './formatMoney'
import { useApiPhotoSrc } from './photoSrc'
import { QuantityStepper } from './QuantityStepper'
import type { CartLine } from './cart'

/** Where a card gets its photo address: the public API, or a resolver for local photos (Theme_Preview). */
export type PhotoSource =
  | { kind: 'api'; slug: string }
  | {
      kind: 'local'
      resolve: (product: Product) => string | undefined
      /** Address of the cover photo for a local draft. Absent: the hero skips the cover. */
      resolveCover?: (coverImageId: string) => string | undefined
    }

export interface PhotoBox {
  width: number
  height: number
}

/** The photo, or a Drawn_Pattern from the product name when there is no id, no address or the load fails (REQ-3.7, 3.8). */
export function ProductMedia({
  product,
  src,
  box,
  hold,
  reducedMotion,
}: {
  product: Product
  src: string | undefined
  box: PhotoBox
  hold?: boolean
  reducedMotion?: boolean
}) {
  const [failedSrc, setFailedSrc] = useState<string | undefined>(undefined)
  const failed = failedSrc === src
  if (product.imageId !== undefined && src && !failed) {
    return (
      <span className="ps-card__frame">
        <DevelopImage
          photoId={product.imageId}
          className="ps-card__photo"
          src={src}
          width={box.width}
          height={box.height}
          loading="lazy"
          alt={product.name}
          hold={hold}
          reducedMotion={reducedMotion}
          onError={() => setFailedSrc(src)}
        />
      </span>
    )
  }
  return (
    <span className="ps-card__media" aria-hidden="true">
      <DrawnPattern seed={product.name} className="ps-card__pattern" />
    </span>
  )
}

/** One product card. Shared by the Customer_Page and the owner's Theme_Preview so photos address and fall back alike. */
export function ProductCard({
  product,
  currency,
  cart,
  onCartChange,
  photo,
  box,
  hold,
  reducedMotion,
}: {
  product: Product
  currency: string
  cart: CartLine[]
  onCartChange: (cart: CartLine[]) => void
  photo: PhotoSource
  box: PhotoBox
  hold?: boolean
  reducedMotion?: boolean
}) {
  const apiSrc = useApiPhotoSrc(photo.kind === 'api' ? photo.slug : undefined, product.imageId)
  const src = photo.kind === 'local' ? photo.resolve(product) : apiSrc
  return (
    <li className={product.available ? 'ps-card' : 'ps-card ps-card--unavailable'}>
      <ProductMedia product={product} src={src} box={box} hold={hold} reducedMotion={reducedMotion} />
      <div className="ps-card__body">
        <h3 className="ps-card__name">{product.name}</h3>
        {product.description && <p className="ps-card__desc">{product.description}</p>}
        <p className="ps-card__price">{formatMinorUnits(product.priceMinorUnits, currency)}</p>
        <div className="ps-card__footer">
          {!product.available && <span className="ps-unavailable-label">Unavailable</span>}
          <QuantityStepper product={product} cart={cart} onCartChange={onCartChange} />
        </div>
      </div>
    </li>
  )
}
