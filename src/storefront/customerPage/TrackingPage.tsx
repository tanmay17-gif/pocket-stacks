import { useEffect, useState } from 'react'
import type { Order, OrderStatus } from '../api/contract'
import { fetchOrder, ShopNotFoundError } from '../api/storefrontClient'
import type { Storefront } from '../../schema/stack'
import { formatMinorUnits } from './formatMoney'
import { OrderConfirmation } from './OrderConfirmation'
import './tracking.css'

export const TIMELINE_STEPS = ['new', 'accepted', 'ready', 'delivered'] as const

const STEP_LABELS: Record<OrderStatus, string> = {
  new: 'Order placed',
  accepted: 'Accepted',
  ready: 'Ready',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
}

export const TRACKING_POLL_MS = 5_000

export function StatusTimeline({ status }: { status: OrderStatus }) {
  if (status === 'cancelled') {
    return (
      <p className="ps-cancelled" role="status">
        This order was cancelled.
      </p>
    )
  }
  const currentIndex = TIMELINE_STEPS.indexOf(status)
  return (
    <ol className="ps-timeline" aria-label="Order progress">
      {TIMELINE_STEPS.map((step, i) => {
        const cls =
          i === currentIndex
            ? 'ps-timeline__step ps-timeline__step--current'
            : i < currentIndex
              ? 'ps-timeline__step ps-timeline__step--done'
              : 'ps-timeline__step'
        return (
          <li key={step} className={cls} aria-current={i === currentIndex ? 'step' : undefined}>
            <span className="ps-timeline__marker" aria-hidden="true">
              {i < currentIndex && (
                <svg viewBox="0 0 16 16" focusable="false">
                  <polyline points="3.5,8.5 6.5,11.5 12.5,4.5" />
                </svg>
              )}
            </span>
            <span className="ps-timeline__label">{STEP_LABELS[step]}</span>
            {i === currentIndex && <span className="ps-timeline__state">Current</span>}
            {i < currentIndex && <span className="ps-timeline__state">Done</span>}
          </li>
        )
      })}
    </ol>
  )
}

function isTerminal(status: OrderStatus): boolean {
  return status === 'delivered' || status === 'cancelled'
}

/** Polls the order status every 5 seconds while the page is visible and online (REQ-4.13, 4.14). */
export function TrackingPage({
  slug,
  orderId,
  onBack,
  storefront = null,
}: {
  slug: string
  orderId: string
  onBack: () => void
  storefront?: Pick<Storefront, 'shopName' | 'whatsapp'> | null
}) {
  const [order, setOrder] = useState<Order | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let done = false

    const tick = async () => {
      if (cancelled || done) return
      if (document.visibilityState === 'visible' && navigator.onLine) {
        try {
          const next = await fetchOrder(slug, orderId)
          if (cancelled) return
          setOrder(next)
          setProblem(null)
          if (isTerminal(next.status)) {
            done = true
            return
          }
        } catch (err) {
          if (cancelled) return
          if (err instanceof ShopNotFoundError) {
            setProblem('We could not find this order.')
            done = true
            return
          }
          setProblem('Could not refresh the status. We will try again.')
        }
      }
      timer = setTimeout(() => void tick(), TRACKING_POLL_MS)
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !done) {
        clearTimeout(timer)
        void tick()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    void tick()
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [slug, orderId])

  return (
    <section className="ps-page" aria-labelledby="ps-track-title">
      <h1 id="ps-track-title">Your order</h1>
      {problem && (
        <p className="ps-message ps-message--error" role="status">
          {problem}
        </p>
      )}
      {!order && !problem && <p className="ps-message">Loading your order...</p>}
      {order && (
        <>
          <StatusTimeline status={order.status} />
          <ul className="ps-lines">
            {order.lines.map((l) => (
              <li key={l.productId} className="ps-line">
                <span className="ps-line__name">
                  {l.quantity} x {l.name}
                </span>
                <span>{formatMinorUnits(l.lineTotalMinorUnits, order.currency)}</span>
              </li>
            ))}
          </ul>
          <p className="ps-total">
            <span>Total</span>
            <span>{formatMinorUnits(order.totalMinorUnits, order.currency)}</span>
          </p>
          <OrderConfirmation order={order} storefront={storefront} />
        </>
      )}
      <button type="button" className="ps-btn ps-btn--secondary" onClick={onBack}>
        Back to the shop
      </button>
    </section>
  )
}
