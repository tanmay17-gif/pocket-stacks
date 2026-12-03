import { useState } from 'react'
import { stripImageIds } from '../photos/stripPhotos'
import type { PocketStacksDB, StackRow } from '../data/db'
import { saveStack } from '../data/repositories/stacksRepo'
import type { Stack } from '../schema/stack'

export interface SharePreviewCardProps {
  stack: Stack
  db: PocketStacksDB
  /** Called after the forked stack has been saved. */
  onAdd: () => void
  onDismiss: () => void
}

/** DS-SHARE: preview of a received stack. Nothing is written until "Add" is pressed (REQ-4.3). */
export function SharePreviewCard({
  stack,
  db,
  onAdd,
  onDismiss,
}: SharePreviewCardProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const collectionNames = Object.keys(stack.collections)

  const handleAdd = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      // Structure only: no record rows are copied (REQ-5.3).
      const enriched: Stack = {
        ...stripImageIds(structuredClone(stack)),
        forkedFrom: { name: stack.name, version: stack.version },
      }
      const row: StackRow = {
        id: crypto.randomUUID(),
        name: enriched.name,
        stack: enriched,
        createdAt: new Date().toISOString(),
      }
      await saveStack(db, row)
      onAdd()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add this app')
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
          onClick={() => void handleAdd()}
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
