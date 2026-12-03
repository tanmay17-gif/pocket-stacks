import { useEffect, useSyncExternalStore } from 'react'
import { getAlertBadge, getAppPoller, subscribeAlertBadge } from './appAlerts'
import { requestOpenInbox } from './inboxRequest'

export const APP_TITLE = 'Pocket Stacks'

/** Pure: `(n) Pocket Stacks` while n > 0, else `Pocket Stacks` (Requirements 9.3, 9.4). */
export function titleForBadge(n: number): string {
  return n > 0 ? `(${n}) ${APP_TITLE}` : APP_TITLE
}

export function useAlertBadge(): number {
  return useSyncExternalStore(subscribeAlertBadge, getAlertBadge)
}

/** Keeps the document title in line with the Alert_Badge on every screen. */
export function useAlertTitle(): void {
  const n = useAlertBadge()
  useEffect(() => {
    document.title = titleForBadge(n)
  }, [n])
}

function firstShopWithNew(): string | undefined {
  const { ordersByShop } = getAppPoller().getSnapshot()
  return Object.keys(ordersByShop).find((id) => (ordersByShop[id] ?? []).some((o) => o.status === 'new'))
}

/** The Alert_Badge: new orders over all shops. Hidden at zero and on the Landing_Page (Requirement 9.2). */
export function AlertBadge({ hidden }: { hidden?: boolean }) {
  const n = useAlertBadge()
  if (hidden || n <= 0) return null
  return (
    <button
      type="button"
      className="retro-btn"
      aria-label={`${n} new ${n === 1 ? 'order' : 'orders'}. Open orders`}
      onClick={() => {
        const id = firstShopWithNew()
        if (id) requestOpenInbox(id)
      }}
      style={{
        position: 'fixed',
        top: 'calc(8px + env(safe-area-inset-top, 0px))',
        right: 8,
        zIndex: 35,
        minHeight: 44,
        minWidth: 44,
        padding: '0 10px',
        background: '#000',
        color: '#fff',
      }}
    >
      {n > 99 ? '99+' : n} new
    </button>
  )
}
