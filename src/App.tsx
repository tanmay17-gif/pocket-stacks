import { useEffect, useState } from 'react'
import { db } from './data/db'
import { requestPersistentStorage } from './data/storage'
import { StackRenderer } from './engine/StackRenderer'
import { loadStack } from './schema/stack'
import tailorTracker from './stacks/tailor-tracker.json'
import { detectAndDecodeFragment, type LinkDecodeResult } from './share/linkHandler'
import { OfflineBadge } from './ui/OfflineBadge'
import { OrderFormViewer } from './ui/OrderFormViewer'
import { SharePreviewCard } from './ui/SharePreviewCard'

const stack = loadStack(tailorTracker)

export default function App() {
  const [notice, setNotice] = useState<string | null>(null)
  const [link, setLink] = useState<Extract<LinkDecodeResult, { kind: 'stack' | 'orderForm' }> | null>(null)

  // REQ-7.1: request persistent storage once on first mount.
  useEffect(() => {
    void requestPersistentStorage(db, setNotice)
  }, [])

  // DS-DECODE-LINK: detect a share link once on mount. No DB writes here.
  useEffect(() => {
    void detectAndDecodeFragment().then((result) => {
      if (result.kind === 'stack' || result.kind === 'orderForm') {
        setLink(result)
      } else if (result.kind === 'error') {
        setNotice(`Could not open shared link: ${result.message}`)
      }
    })
  }, [])

  const clearLink = (): void => {
    setLink(null)
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  // No AI-edit controls exist yet. When added (ai-builder spec), gate them on
  // useOnlineStatus() and show an explanatory label while offline (REQ-7.7).
  return (
    <main className="dither min-h-full flex items-start justify-center p-4">
      <OfflineBadge />
      <div className="w-full max-w-sm">
        {notice !== null && (
          <div
            role="alert"
            style={{
              border: '2px solid #000',
              background: '#fff',
              padding: 8,
              marginBottom: 8,
              minHeight: 44,
              fontFamily: 'var(--font-pixel)',
            }}
          >
            {notice}{' '}
            <button
              type="button"
              onClick={() => setNotice(null)}
              style={{ minHeight: 44, minWidth: 44, border: '2px solid #000' }}
            >
              OK
            </button>
          </div>
        )}
        {link?.kind === 'stack' && (
          <SharePreviewCard stack={link.stack} db={db} onAdd={clearLink} onDismiss={clearLink} />
        )}
        {link?.kind === 'orderForm' && <OrderFormViewer catalog={link.catalog} />}
        <StackRenderer stack={stack} />
      </div>
    </main>
  )
}
