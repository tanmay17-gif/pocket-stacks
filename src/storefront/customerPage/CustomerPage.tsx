import { useEffect, useState } from 'react'
import { buildCopyLink } from '../../copy/copyLink'
import type { Storefront } from '../../schema/stack'
import { OrderIdSchema } from '../api/contract'
import { fetchPublicStorefront, ShopNotFoundError } from '../api/storefrontClient'
import { cartDisplayTotal, cartItemCount, type CartLine } from './cart'
import { CartSheet } from './CartSheet'
import { formatMinorUnits } from './formatMoney'
import { recallOrderIds, rememberOrder } from './orderMemory'
import { isValidSlugFormat } from './slug'
import { StorefrontView } from './StorefrontView'
import { ThemedRoot } from './ThemedRoot'
import { TrackingPage } from './TrackingPage'

type Load =
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'closed' }
  | { kind: 'error' }
  | { kind: 'ready'; storefront: Storefront }

/** Reads `?s=<slug>` and optional `&o=<orderId>` from the address. */
export function readCustomerParams(search: string): { slug: string | null; orderId: string | null } {
  const params = new URLSearchParams(search)
  const o = params.get('o')
  return { slug: params.get('s'), orderId: o !== null && OrderIdSchema.safeParse(o).success ? o : null }
}

function setAddress(slug: string, orderId: string | null): void {
  const query = orderId ? `?s=${encodeURIComponent(slug)}&o=${encodeURIComponent(orderId)}` : `?s=${encodeURIComponent(slug)}`
  history.replaceState(null, '', query)
}

function Message({ children, onRetry }: { children: string; onRetry?: () => void }) {
  return (
    <section className="ps-page">
      <p className="ps-message" role="status">
        {children}
      </p>
      {onRetry && (
        <button type="button" className="ps-btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </section>
  )
}

export function CustomerPage() {
  const initial = readCustomerParams(window.location.search)
  const slug = isValidSlugFormat(initial.slug) ? initial.slug : null
  const [load, setLoad] = useState<Load>(slug ? { kind: 'loading' } : { kind: 'notFound' })
  const [attempt, setAttempt] = useState(0)
  const [cart, setCart] = useState<CartLine[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [trackingId, setTrackingId] = useState<string | null>(initial.orderId)
  const [banner, setBanner] = useState<string | null>(null)

  // A malformed slug never causes a request (REQ-10.9).
  useEffect(() => {
    if (!slug) return
    let cancelled = false
    setLoad({ kind: 'loading' })
    fetchPublicStorefront(slug)
      .then((res) => {
        if (cancelled) return
        setLoad(res.closed ? { kind: 'closed' } : { kind: 'ready', storefront: res.storefront })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLoad(err instanceof ShopNotFoundError ? { kind: 'notFound' } : { kind: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [slug, attempt])

  // Before the storefront loads, the fallback theme styles the loading and not-found screens (REQ-13.9).
  const themeId = load.kind === 'ready' ? load.storefront.themeId : ''
  // Dev builds label local test data. The branch is static so production drops it (REQ-11.5).
  useEffect(() => {
    if (import.meta.env.VITE_LOCAL_DEV === '1') {
      void import('../localDevApi').then((m) => setBanner(m.LOCAL_DEV_BANNER_TEXT))
    }
  }, [])

  const body = (() => {
    if (!slug || load.kind === 'notFound') return <Message>Shop not found.</Message>
    if (load.kind === 'loading') return <Message>Loading the shop...</Message>
    if (load.kind === 'error') {
      return (
        <Message onRetry={() => setAttempt((n) => n + 1)}>
          We could not load the shop. Check your connection and try again.
        </Message>
      )
    }
    if (load.kind === 'closed' && !trackingId) return <Message>This shop is closed right now.</Message>
    if (trackingId) {
      return (
        <TrackingPage
          slug={slug}
          orderId={trackingId}
          storefront={load.kind === 'ready' ? load.storefront : null}
          onBack={() => {
            setAddress(slug, null)
            setTrackingId(null)
          }}
        />
      )
    }
    if (load.kind !== 'ready') return null
    const { storefront } = load
    const count = cartItemCount(cart)
    const remembered = recallOrderIds(slug)[0]
    return (
      <>
        <div className={count > 0 ? 'ps-page ps-page--with-bar' : 'ps-page'}>
          <StorefrontView
            storefront={storefront}
            cart={cart}
            onCartChange={setCart}
            photo={{ kind: 'api', slug }}
          >
            {storefront.copyPermission === true && (
              <p>
                <a className="ps-btn ps-btn--secondary" href={buildCopyLink(window.location.origin + window.location.pathname, slug)}>
                  Make it mine
                </a>
              </p>
            )}
            {remembered && (
              <p>
                <button
                  type="button"
                  className="ps-btn ps-btn--secondary"
                  onClick={() => {
                    setAddress(slug, remembered)
                    setTrackingId(remembered)
                  }}
                >
                  Track my last order
                </button>
              </p>
            )}
          </StorefrontView>
        </div>
        {count > 0 && !sheetOpen && (
          <div className="ps-bar">
            <button type="button" className="ps-bar__btn" onClick={() => setSheetOpen(true)}>
              <span>
                {count} {count === 1 ? 'item' : 'items'}
              </span>
              <span>View cart {formatMinorUnits(cartDisplayTotal(cart, storefront), storefront.currency)}</span>
            </button>
          </div>
        )}
        {sheetOpen && count > 0 && (
          <CartSheet
            slug={slug}
            storefront={storefront}
            cart={cart}
            onCartChange={(next) => {
              setCart(next)
              if (next.length === 0) setSheetOpen(false)
            }}
            onClose={() => setSheetOpen(false)}
            onPlaced={(order) => {
              rememberOrder(slug, order.orderId)
              setAddress(slug, order.orderId)
              setCart([])
              setSheetOpen(false)
              setTrackingId(order.orderId)
            }}
          />
        )}
      </>
    )
  })()

  return (
    <ThemedRoot themeId={themeId}>
      {banner && <p className="ps-banner">{banner}</p>}
      {body}
    </ThemedRoot>
  )
}
