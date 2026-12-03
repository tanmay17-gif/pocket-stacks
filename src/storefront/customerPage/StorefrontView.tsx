import { useRef, type ReactNode } from 'react'
import type { Storefront } from '../../schema/stack'
import { photoBoxOf, resolveTheme } from '../theme/themes'
import type { CartLine } from './cart'
import { groupByCategory } from './groupByCategory'
import { ShopHero } from './ShopHero'
import { ProductCard, type PhotoSource } from './ProductCard'

/** Header and product list of a storefront. Reused by Theme_Preview with a draft and local photo addresses. */
export function StorefrontView({
  storefront,
  cart,
  onCartChange,
  photo,
  embedded = false,
  children,
}: {
  storefront: Storefront
  cart: CartLine[]
  onCartChange: (cart: CartLine[]) => void
  photo: PhotoSource
  /** Embedded in another page (the landing Theme_Showcase): headings are `h3`, so the host page keeps its one `h1`. */
  embedded?: boolean
  /** Extra content under the header, such as the "Track my last order" button. */
  children?: ReactNode
}) {
  const productsRef = useRef<HTMLDivElement>(null)
  const box = photoBoxOf(resolveTheme(storefront.themeId))
  return (
    <>
      <ShopHero
        storefront={storefront}
        photo={photo}
        embedded={embedded}
        onOrder={() => productsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />
      <div className="ps-shop" ref={productsRef}>
      {children}
      {groupByCategory(storefront.products).map((g) => (
        <section key={g.category} className="ps-category" aria-label={g.category}>
          {embedded ? <h3 className="ps-category__title">{g.category}</h3> : <h2>{g.category}</h2>}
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
      </div>
    </>
  )
}
