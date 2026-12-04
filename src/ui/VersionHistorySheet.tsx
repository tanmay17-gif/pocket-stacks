import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PocketStacksDB, StackVersionRow } from '../data/db'
import { getVersionsForStack } from '../data/repositories/stackVersionsRepo'
import { getStack } from '../data/repositories/stacksRepo'
import { DrawnPattern } from '../art/DrawnPattern.tsx'
import { getImage } from '../photos/imageStore'
import type { Stack } from '../schema/stack'
import {
  buildVersionSnapshot,
  restoreToVersion,
  undoLastPatch,
} from '../data/versionHistory'
import { RewindSlider, stepText, type RewindStep } from './RewindSlider'

export interface VersionHistorySheetProps {
  stackId: string
  db: PocketStacksDB
  onClose: () => void
}

const previewCss = `
.rewind-preview { transition: opacity 120ms; }
@media (prefers-reduced-motion: reduce) { .rewind-preview { transition: none; } }
`

/** Product or cover picture; falls back to a Drawn_Pattern when the Image_Row is missing (REQ-15.10). */
function ProductThumb({
  db,
  imageId,
  seed,
  size = 32,
}: {
  db: PocketStacksDB
  imageId: string | undefined
  /** Text the fallback pattern is drawn from: the product name or shop name. */
  seed: string
  size?: number
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let revoked = false
    let made: string | null = null
    if (imageId) {
      void getImage(db, imageId)
        .then((row) => {
          if (revoked || !row) return
          made = URL.createObjectURL(row.blob)
          setUrl(made)
        })
        .catch(() => undefined)
    }
    return () => {
      revoked = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [db, imageId])
  if (url) {
    return <img src={url} alt="" width={size} height={size} style={{ objectFit: 'cover' }} />
  }
  return (
    <span aria-hidden="true" data-fallback="drawn-pattern" style={{ display: 'inline-block', width: size, height: size, flex: 'none' }}>
      <DrawnPattern seed={seed} />
    </span>
  )
}

/** Read-only Rewind_Preview of one Version_Snapshot (REQ-15.3). Exported for render tests. */
export function RewindPreview({ stack, db }: { stack: Stack; db: PocketStacksDB }) {
  const products = stack.storefront?.products ?? []
  return (
    <div
      className="rewind-preview"
      aria-label="Preview of this version"
      style={{ border: '2px solid #000', padding: 8, marginTop: 8 }}
    >
      <style>{previewCss}</style>
      {stack.storefront && (
        <div data-rewind-cover="" style={{ marginBottom: 4 }}>
          <ProductThumb
            key={stack.storefront.coverImageId ?? 'none'}
            db={db}
            imageId={stack.storefront.coverImageId}
            seed={stack.storefront.shopName}
            size={64}
          />
        </div>
      )}
      <p className="font-pixel" style={{ margin: '0 0 4px' }}>
        {stack.name}
      </p>
      <ul style={{ margin: 0, paddingLeft: 20, fontSize: 16 }}>
        {stack.cards.map((c) => (
          <li key={c.id}>{c.title}</li>
        ))}
      </ul>
      {products.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, fontSize: 16 }}>
          {products.map((p) => (
            <li key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <ProductThumb key={p.imageId ?? 'none'} db={db} imageId={p.imageId} seed={p.name} />
              <span>{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** DS-HIST: bottom sheet with the Rewind_Slider over a stack's versions (REQ-5.4, REQ-15). */
export function VersionHistorySheet({
  stackId,
  db,
  onClose,
}: VersionHistorySheetProps) {
  const [versions, setVersions] = useState<StackVersionRow[]>([]) // newest first
  const [stack, setStack] = useState<Stack | null>(null)
  const [selected, setSelected] = useState<number | null>(null) // null = current
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [rows, stackRow] = await Promise.all([
      getVersionsForStack(db, stackId),
      getStack(db, stackId),
    ])
    setVersions(rows)
    setStack(stackRow?.stack ?? null)
    setSelected(null)
  }, [db, stackId])

  useEffect(() => {
    let cancelled = false
    void Promise.all([getVersionsForStack(db, stackId), getStack(db, stackId)]).then(
      ([rows, stackRow]) => {
        if (cancelled) return
        setVersions(rows)
        setStack(stackRow?.stack ?? null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [db, stackId])

  const run = async (op: () => Promise<void>): Promise<void> => {
    setError(null)
    try {
      await op()
      await reload()
    } catch {
      setError('Could not restore. Nothing was changed.')
    }
  }

  // Oldest first, current Stack at the right end (REQ-15.1).
  const steps = useMemo<RewindStep[]>(
    () => [
      ...[...versions]
        .reverse()
        .map((v) => ({ versionId: v.id, createdAt: v.createdAt, patch: v.patch })),
      { versionId: null, createdAt: null, patch: null },
    ],
    [versions],
  )
  const currentIndex = steps.length - 1
  const index = selected === null ? currentIndex : Math.min(selected, currentIndex)
  const step = steps[index]
  const empty = versions.length === 0

  const snapshot = useMemo<Stack | null>(() => {
    if (!stack || !step) return null
    if (step.versionId === null) return stack
    try {
      return buildVersionSnapshot(stack, versions, step.versionId)
    } catch {
      return null
    }
  }, [stack, versions, step])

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

      <RewindSlider
        steps={steps}
        value={index}
        onChange={setSelected}
        disabled={empty}
      />

      {empty ? (
        <p style={{ fontSize: 16 }}>Nothing to rewind. No changes yet.</p>
      ) : (
        step && (
          <>
            <p style={{ fontSize: 16, margin: '4px 0' }}>{stepText(step)}</p>
            {snapshot && <RewindPreview stack={snapshot} db={db} />}
            <button
              type="button"
              className="retro-btn"
              style={{ minHeight: 44, marginTop: 8, width: '100%' }}
              disabled={step.versionId === null}
              onClick={() => {
                const id = step.versionId
                if (id !== null) void run(() => restoreToVersion(stackId, id, db))
              }}
            >
              Restore this version
            </button>
          </>
        )
      )}
    </div>
  )
}
