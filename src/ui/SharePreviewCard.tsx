import { useState } from 'react'
import type { PocketStacksDB, StackRow } from '../data/db'
import { saveCopy } from '../copy/makeItMine'
import type { Stack } from '../schema/stack'
import { CopyScopeList } from './CopyLinkScreen'

export interface SharePreviewCardProps {
  stack: Stack
  db: PocketStacksDB
  /** Called after "Add to my apps" has saved the copy. */
  onAdd: (row: StackRow) => void
  /** Called after "Make it mine" has saved the copy. The caller opens it and says it is private. */
  onCopied?: (row: StackRow) => void
  onDismiss: () => void
}

/** DS-SHARE: preview of a received stack. Nothing is written until "Add" is pressed (REQ-4.3). */
export function SharePreviewCard({
  stack,
  db,
  onAdd,
  onCopied,
  onDismiss,
}: SharePreviewCardProps) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const collectionNames = Object.keys(stack.collections)

  // "Add to my apps" and "Make it mine" share this one path (Requirement 13.1). Validation runs
  // before any write, so a failure saves nothing (Requirement 13.14).
  const makeCopy = async (done: (row: StackRow) => void): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      done(await saveCopy(db, stack))
    } catch (e) {
      setError(e instanceof Error && e.name !== 'ZodError' ? e.message : 'Could not add this app')
      setBusy(false)
    }
  }

  return (
    <div
      className="retro-card font-body"
      role="dialog"
      aria-label="Shared app preview"
      style={{ padding: 16, borderRadius: 0, fontSize: '1rem' }}
    >
      <h2
        className="font-pixel"
        style={{ fontFamily: 'var(--font-pixel)', margin: '0 0 8px', fontSize: '1.25rem' }}
      >
        {stack.name}
      </h2>
      <p style={{ fontSize: '1rem', margin: '0 0 8px' }}>
        {stack.cards.length} {stack.cards.length === 1 ? 'card' : 'cards'}
      </p>
      <ul style={{ fontSize: '1rem', margin: '0 0 16px', paddingLeft: 20 }}>
        {collectionNames.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      {confirming && <CopyScopeList />}
      {error !== null && (
        <p role="alert" style={{ fontSize: '1rem', margin: '0 0 8px' }}>
          {error}
        </p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button
          type="button"
          className="retro-btn"
          disabled={busy}
          onClick={() => void makeCopy(onAdd)}
          style={{
            border: '2px solid #000',
            borderRadius: 6,
            minHeight: 44,
            fontFamily: 'var(--font-pixel)',
          }}
        >
          Add to my apps
        </button>
        <button
          type="button"
          className="retro-btn"
          disabled={busy}
          onClick={() =>
            confirming ? void makeCopy(onCopied ?? onAdd) : setConfirming(true)
          }
          style={{
            border: '2px solid #000',
            borderRadius: 6,
            minHeight: 44,
            fontFamily: 'var(--font-pixel)',
          }}
        >
          {confirming ? 'Make my copy' : 'Make it mine'}
        </button>
        <button
          type="button"
          className="font-body"
          onClick={onDismiss}
          style={{
            minHeight: 44,
            background: 'transparent',
            border: 'none',
            textDecoration: 'underline',
            fontSize: '1rem',
            cursor: 'pointer',
          }}
        >
          Dismiss
        </button>
      </div>
    </div>
  )
}
