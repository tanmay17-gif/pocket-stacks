import type { ReactNode } from 'react'
import type { Storefront } from '../../schema/stack'
import { photoBoxOf, resolveTheme } from '../theme/themes'
import type { CartLine } from './cart'
import { groupByCategory } from './groupByCategory'
import { ProductCard, type PhotoSource } from './ProductCard'

/** Header and product list of a storefront. Reused by Theme_Preview with a draft and local photo addresses. */
export function StorefrontView({
  storefront,
  cart,
  onCartChange,
  photo,
  children,
}: {
  storefront: Storefront
  cart: CartLine[]
  onCartChange: (cart: CartLine[]) => void
  photo: PhotoSource
  /** Extra content under the header, such as the "Track my last order" button. */
  children?: ReactNode
}) {
  const box = photoBoxOf(resolveTheme(storefront.themeId))
  return (
    <>
      <header className="ps-header">
        <h1>{storefront.shopName}</h1>
        {storefront.tagline && <p className="ps-tagline">{storefront.tagline}</p>}
      </header>
      {children}
      {groupByCategory(storefront.products).map((g) => (
        <section key={g.category} className="ps-category" aria-label={g.category}>
          <h2>{g.category}</h2>
          <ul className="ps-grid">
            {g.products.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                currency={storefront.currency}
                cart={cart}
                onCartChange={onCartChange}
                photo={photo}
                box={box}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
