import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { TOAST_MS, dismissToast, getToasts, subscribeToasts, type ToastItem } from './channels/toast'
import { requestOpenInbox } from './inboxRequest'

const CSS = `
.alert-toasts { position: fixed; left: 8px; right: 8px; top: calc(8px + env(safe-area-inset-top, 0px)); z-index: 60;
  display: flex; flex-direction: column; gap: 6px; pointer-events: none; max-width: 24rem; margin: 0 auto; }
.alert-toast { pointer-events: auto; background: #fff; color: #000; border: 2px solid #000; box-shadow: 3px 3px 0 #000;
  padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.alert-toast button:focus-visible { outline: 3px solid #000; outline-offset: 2px; }
`

function ToastView({ toast }: { toast: ToastItem }) {
  const [focused, setFocused] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // 8 s after the last change, unless a control inside the toast has keyboard focus (Requirement 9.7).
  useEffect(() => {
    if (focused) return
    const t = setTimeout(() => dismissToast(toast.id), TOAST_MS)
    return () => clearTimeout(t)
  }, [toast.id, toast.version, focused])

  return (
    <div
      ref={rootRef}
      role="status"
      className="alert-toast font-body"
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      <span>{toast.text}</span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {toast.shopId !== undefined && (
          <button
            type="button"
            className="retro-btn"
            style={{ minHeight: 44, minWidth: 44 }}
            onClick={() => {
              const shopId = toast.shopId
              dismissToast(toast.id)
              if (shopId) requestOpenInbox(shopId)
            }}
          >
            Open orders
          </button>
        )}
        <button type="button" className="retro-btn" style={{ minHeight: 44, minWidth: 44 }} onClick={() => dismissToast(toast.id)}>
          Close
        </button>
      </div>
    </div>
  )
}

/** Stack of at most three Toasts (Requirements 9.6 to 9.8). */
export function OrderAlertToasts() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts)
  if (toasts.length === 0) return null
  return (
    <>
      <style>{CSS}</style>
      <div className="alert-toasts">
        {toasts.map((t) => (
          <ToastView key={t.id} toast={t} />
        ))}
      </div>
    </>
  )
}
