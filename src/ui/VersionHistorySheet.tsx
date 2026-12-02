import { useCallback, useEffect, useState } from 'react'
import type { PocketStacksDB, StackVersionRow } from '../data/db'
import { getVersionsForStack } from '../data/repositories/stackVersionsRepo'
import { restoreToVersion, undoLastPatch } from '../data/versionHistory'

export interface VersionHistorySheetProps {
  stackId: string
  db: PocketStacksDB
  onClose: () => void
}

/** DS-HIST: bottom sheet listing a stack's versions, newest first (REQ-5.4). */
export function VersionHistorySheet({
  stackId,
  db,
  onClose,
}: VersionHistorySheetProps) {
  const [versions, setVersions] = useState<StackVersionRow[]>([])
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setVersions(await getVersionsForStack(db, stackId))
  }, [db, stackId])

  useEffect(() => {
    let cancelled = false
    void getVersionsForStack(db, stackId).then((rows) => {
      if (!cancelled) setVersions(rows)
    })
    return () => {
      cancelled = true
    }
  }, [db, stackId])

  const run = async (op: () => Promise<void>): Promise<void> => {
    setError(null)
    try {
      await op()
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Version history"
      className="font-body"
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        maxHeight: '60vh',
        overflowY: 'auto',
        background: '#fff',
        borderTop: '3px solid #000',
        borderRadius: 0,
        padding: 12,
        zIndex: 50,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <button
          type="button"
          className="retro-btn"
          style={{ minHeight: 44 }}
          disabled={versions.length === 0}
          onClick={() => void run(() => undoLastPatch(stackId, db))}
        >
          Undo
        </button>
        <h2 className="font-pixel" style={{ margin: 0, alignSelf: 'center' }}>
          History
        </h2>
        <button
          type="button"
          className="retro-btn"
          style={{ minHeight: 44 }}
          onClick={onClose}
        >
          Close
        </button>
      </div>

      {error !== null && (
        <p role="alert" style={{ fontSize: 16 }}>
          {error}
        </p>
      )}

      {versions.length === 0 ? (
        <p style={{ fontSize: 16 }}>No changes yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {versions.map((v) => (
            <li key={v.id} style={{ marginBottom: 8 }}>
              <button
                type="button"
                className="retro-btn"
                style={{
                  width: '100%',
                  minHeight: 44,
                  textAlign: 'left',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
                onClick={() => void run(() => restoreToVersion(stackId, v.id, db))}
              >
                <span style={{ fontSize: 16 }}>{v.patch.type}</span>
                <span style={{ fontSize: 16 }}>{v.createdAt}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
