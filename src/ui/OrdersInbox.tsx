import { useState } from 'react'
import type { Order, OrderStatus } from '../storefront/api/contract'
import {
  ACTION_LABELS,
  PUBLISH_AGAIN_MESSAGE,
  STATUS_LABELS,
  allowedActions,
  formatOrderTime,
  formatOrderTotal,
  summarizeOrderLines,
} from '../storefront/ordersInbox'
import type { OrdersInboxState } from './useOrdersInbox'

const panel: React.CSSProperties = {
  background: '#fff',
  border: '2px solid #000',
  boxShadow: '3px 3px 0 #000',
  padding: 12,
  marginBottom: 8,
}

function OrderRow({
  order,
  busy,
  note,
  onAction,
}: {
  order: Order
  busy: boolean
  note?: string
  onAction: (status: OrderStatus) => void
}) {
  const actions = allowedActions(order.status)
  return (
    <li style={{ border: '2px solid #000', padding: 8, marginBottom: 8, listStyle: 'none' }}>
      {/* All text below is rendered as plain text by React. */}
      <p className="font-body" style={{ margin: '0 0 2px' }}>
        <strong>{order.customerName}</strong>
      </p>
      <p className="font-body" style={{ margin: '0 0 2px' }}>{summarizeOrderLines(order)}</p>
      <p className="font-body" style={{ margin: '0 0 2px' }}>
        {formatOrderTotal(order)} · {formatOrderTime(order.createdAt)}
      </p>
      <p className="font-body" style={{ margin: '0 0 6px' }}>
        Status: <strong>{STATUS_LABELS[order.status]}</strong>
      </p>
      {note && (
        <p role="status" className="font-body" style={{ margin: '0 0 6px' }}>
          {note}
        </p>
      )}
      {actions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {actions.map((s) => (
            <button
              key={s}
              type="button"
              className="retro-btn"
              style={{ minHeight: 44, minWidth: 44 }}
              disabled={busy}
              onClick={() => onAction(s)}
            >
              {ACTION_LABELS[s]}
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

/** Orders_Inbox screen (Requirements 6.6 to 6.10, 6.17, 6.19, 6.20). */
export function OrdersInbox({ inbox, onClose }: { inbox: OrdersInboxState; onClose: () => void }) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  const act = async (order: Order, status: OrderStatus) => {
    setBusyId(order.orderId)
    setError(null)
    setNotes((n) => ({ ...n, [order.orderId]: '' }))
    const result = await inbox.changeStatus(order.orderId, status)
    setBusyId(null)
    if (!result) return
    if (result.kind === 'conflict') {
      setNotes((n) => ({
        ...n,
        [order.orderId]: `This order was already changed. Its status is now ${STATUS_LABELS[result.order.status]}.`,
      }))
    } else if (result.kind === 'error') {
      setError(result.message)
    }
  }

  return (
    <div style={panel} role="dialog" aria-label="Orders">
      <h2 className="font-pixel" style={{ margin: '0 0 8px', fontSize: '1.1rem' }}>
        ORDERS{inbox.newCount > 0 ? ` (${inbox.newCount} new)` : ''}
      </h2>
      {inbox.authRejected && (
        <p role="alert" className="font-body" style={{ margin: '0 0 8px' }}>
          {PUBLISH_AGAIN_MESSAGE}
        </p>
      )}
      {error && (
        <p role="alert" className="font-body" style={{ margin: '0 0 8px' }}>
          {error}
        </p>
      )}
      <label
        className="font-body"
        style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 8 }}
      >
        <input
          type="checkbox"
          checked={inbox.soundOn}
          onChange={(e) => inbox.setSound(e.target.checked)}
          style={{ width: 24, height: 24 }}
        />
        Play a sound when a new order arrives
      </label>
      {!inbox.published && !inbox.authRejected ? (
        <p className="font-body">Publish your shop to receive orders.</p>
      ) : inbox.orders.length === 0 ? (
        <p className="font-body">No orders yet.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0 }}>
          {inbox.orders.map((o) => (
            <OrderRow
              key={o.orderId}
              order={o}
              busy={busyId === o.orderId}
              note={notes[o.orderId]}
              onAction={(s) => void act(o, s)}
            />
          ))}
        </ul>
      )}
      <button type="button" className="retro-btn" style={{ minHeight: 44, minWidth: 44 }} onClick={onClose}>
        CLOSE
      </button>
    </div>
  )
}
