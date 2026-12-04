import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useFlip } from '../../flip/useFlip'
import type { Storefront } from '../../schema/stack'
import { photoBoxOf, resolveTheme } from '../theme/themes'
import type { CartLine } from './cart'
import { groupByCategory } from './groupByCategory'
import { ShopHero } from './ShopHero'
import { ProductCard, type PhotoSource } from './ProductCard'

/** Header and product list of a storefront. Reused by Theme_Preview with a draft and local photo addresses. */
/** Reduced_Motion flag, read once per render pass. */
function readReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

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
  const theme = resolveTheme(storefront.themeId)
  const box = photoBoxOf(theme)
  const hold = theme.id === 'classic'
  const reducedMotion = readReducedMotion()
  const groups = groupByCategory(storefront.products)
  const total = groups.reduce((n, g) => n + g.products.length, 0)
  const isStack = theme.layout === 'stack'
  const [showAll, setShowAll] = useState(false)
  const flipState = useFlip(isStack ? total : 0)
  const stacked = isStack && !showAll && total > 0
  const topIndex = flipState.index
  const { headingRef } = flipState

  // Non-top cards are inert; focus target is the top card's name (REQ-6.3).
  useLayoutEffect(() => {
    const cards = productsRef.current?.querySelectorAll<HTMLElement>('.ps-card')
    if (!cards) return
    cards.forEach((el, i) => {
      if (stacked && i !== topIndex) {
        el.setAttribute('inert', '')
        el.setAttribute('data-stack-off', '')
      } else {
        el.removeAttribute('inert')
        el.removeAttribute('data-stack-off')
      }
    })
    const name = stacked ? cards[topIndex]?.querySelector<HTMLElement>('.ps-card__name') : null
    if (name) name.tabIndex = -1
    headingRef.current = name ?? null
  })

  let seen = 0
  return (
    <>
      <ShopHero
        storefront={storefront}
        photo={photo}
        embedded={embedded}
        hold={hold}
        reducedMotion={reducedMotion}
        onOrder={() => productsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />
      <div className="ps-shop" ref={productsRef} {...(stacked ? flipState.containerProps : {})}>
      {children}
      {isStack && total > 0 && (
        <div className="ps-stackbar">
          {stacked && (
            <>
              <button type="button" className="ps-stackbar__edge ps-stackbar__edge--prev" tabIndex={-1} aria-hidden="true" onClick={() => flipState.edgeTap('prev')} />
              <button type="button" className="ps-stackbar__edge ps-stackbar__edge--next" tabIndex={-1} aria-hidden="true" onClick={() => flipState.edgeTap('next')} />
              <button type="button" className="ps-btn ps-btn--secondary ps-stackbar__arrow" aria-label="Previous card" onClick={flipState.prev}>
                <span aria-hidden="true">&lsaquo;</span>
              </button>
              <span className="ps-stackbar__pos" aria-hidden="true">
                {topIndex + 1} / {total}
              </span>
              <button type="button" className="ps-btn ps-btn--secondary ps-stackbar__arrow" aria-label="Next card" onClick={flipState.next}>
                <span aria-hidden="true">&rsaquo;</span>
              </button>
            </>
          )}
          <button type="button" className="ps-btn ps-btn--secondary ps-stackbar__list" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Back to stack' : 'Show full list'}
          </button>
          <p className="ps-stackbar__live" role="status" aria-live="polite">
            {stacked ? flipState.liveText : ''}
          </p>
        </div>
      )}
      {groups.map((g) => {
        const start = seen
        seen += g.products.length
        const sectionHidden = stacked && !(topIndex >= start && topIndex < seen)
        return (
        <section key={g.category} className="ps-category" aria-label={g.category} hidden={sectionHidden || undefined}>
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
                hold={hold}
                reducedMotion={reducedMotion}
              />
            ))}
          </ul>
        </section>
        )
      })}
      </div>
    </>
  )
}
