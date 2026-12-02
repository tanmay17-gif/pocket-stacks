import { useState } from 'react'
import type { PocketStacksDB } from '../data/db'
import { decode } from '../share/codec'
import { OrderDataSchema, type Catalog, type OrderData } from '../share/orderForm'
import { confirmImport, decodeOrderCode } from '../share/orderImport'

export interface OrderImportSheetProps {
  db: PocketStacksDB
  stackId: string
  catalog: Catalog
  onClose: () => void
}

type Feedback =
  | { kind: 'error'; message: string }
  | { kind: 'duplicate' }
  | { kind: 'priceMismatch'; fields: string[]; order: OrderData; code: string }

async function parseOrder(code: string): Promise<OrderData | null> {
  const decoded = await decode(code)
  if (!decoded.ok) return null
  try {
    const parsed = OrderDataSchema.safeParse(JSON.parse(decoded.value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** DS-IMPORT: owner pastes an order code, reviews warnings, and confirms. */
export function OrderImportSheet({ db, stackId, catalog, onClose }: OrderImportSheetProps) {
  const [text, setText] = useState('')
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (order: OrderData, code: string) => {
    await confirmImport(order, code, stackId, catalog, db)
    onClose()
  }

  const handleImport = async () => {
    const code = text.trim()
    setBusy(true)
    setFeedback(null)
    try {
      const result = await decodeOrderCode(code, db, stackId, catalog)
      if (result.status === 'error') {
        setFeedback({ kind: 'error', message: result.message })
        return
      }
      if (result.status === 'duplicate') {
        setFeedback({ kind: 'duplicate' })
        return
      }
      const order = await parseOrder(code)
      if (!order) {
        setFeedback({ kind: 'error', message: 'malformed order code' })
        return
      }
      if (result.status === 'priceMismatch') {
        setFeedback({ kind: 'priceMismatch', fields: result.fields, order, code })
        return
      }
      await save(order, code)
    } catch (e) {
      setFeedback({ kind: 'error', message: e instanceof Error ? e.message : 'import failed' })
    } finally {
      setBusy(false)
    }
  }

  const handleConfirm = async () => {
    if (feedback?.kind !== 'priceMismatch') return
    setBusy(true)
    try {
      await save(feedback.order, feedback.code)
    } catch (e) {
      setFeedback({ kind: 'error', message: e instanceof Error ? e.message : 'import failed' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="retro-card" style={{ background: '#fff', padding: 16 }}>
      <h2 className="font-pixel" style={{ margin: '0 0 12px' }}>
        Import Order
      </h2>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Order code"
        placeholder="Paste order code"
        style={{
          width: '100%',
          boxSizing: 'border-box',
          minHeight: 44,
          border: '2px solid #000',
          padding: 8,
          font: 'inherit',
        }}
      />
      <button
        type="button"
        className="retro-btn"
        style={{ minHeight: 44, marginTop: 12 }}
        disabled={busy}
        onClick={handleImport}
      >
        Import
      </button>

      {feedback?.kind === 'error' && (
        <p role="alert" style={{ marginTop: 12 }}>
          {feedback.message}
        </p>
      )}
      {feedback?.kind === 'duplicate' && (
        <p role="alert" style={{ marginTop: 12 }}>
          ⚠ This order has already been imported.
        </p>
      )}
      {feedback?.kind === 'priceMismatch' && (
        <div role="alert" style={{ marginTop: 12 }}>
          <p>⚠ Price or number mismatch in: {feedback.fields.join(', ')}</p>
          <button
            type="button"
            className="retro-btn"
            style={{ minHeight: 44 }}
            disabled={busy}
            onClick={handleConfirm}
          >
            Confirm
          </button>
        </div>
      )}
    </section>
  )
}
