import { useOnlineStatus } from '../data/storage'

/** Fixed top bar shown only while offline (REQ-7.4, REQ-7.5). */
export function OfflineBadge() {
  const online = useOnlineStatus()
  if (online) return null
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        background: '#000',
        color: '#fff',
        fontFamily: 'var(--font-pixel)',
        minHeight: 44,
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        zIndex: 9999,
      }}
    >
      Offline: using works, AI editing paused.
    </div>
  )
}
