import { useState } from 'react'
import type { PocketStacksDB, StackRow } from '../data/db'
import { saveCopy, type CopyPayload } from '../copy/makeItMine'
import { CopyNotAllowedError, ShopNotFoundError, fetchCopyPayload } from '../storefront/api/storefrontClient'

export const COPIED_ITEMS = [
  'The cards and layout',
  'The shop name, tagline, theme, currency and products',
] as const

export const NOT_COPIED_ITEMS = [
  'Records, orders and bills',
  'Photos',
  'WhatsApp numbers, shop links and shop access',
] as const

export const PRIVATE_COPY_MESSAGE =
  'This is your private copy. Changes you make stay on this device and never change the original.'
export const COPY_NOT_ALLOWED_MESSAGE = 'The owner of this shop does not allow copies.'

/** Lists what Make it mine does and does not copy (Requirement 13.7). Shared by both entry points. */
export function CopyScopeList() {
  return (
    <>
      <p className="font-body" style={{ margin: '0 0 4px' }}>
        <strong>What is copied</strong>
      </p>
      <ul className="font-body" style={{ margin: '0 0 8px', paddingLeft: 20 }}>
        {COPIED_ITEMS.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p className="font-body" style={{ margin: '0 0 4px' }}>
        <strong>What is not copied</strong>
      </p>
      <ul className="font-body" style={{ margin: '0 0 12px', paddingLeft: 20 }}>
        {NOT_COPIED_ITEMS.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </>
  )
}

export interface CopyLinkScreenProps {
  slug: string
  db: PocketStacksDB
  /** Called with the saved Copy_Stack row. The caller opens it and shows PRIVATE_COPY_MESSAGE. */
  onCopied: (row: StackRow) => void
  onCancel: () => void
}

/**
 * Make it mine for a Published_Shop. Nothing is requested or saved until the visitor confirms;
 * then it makes one GET and one save (Requirements 13.2, 13.7, 13.17).
 */
export function CopyLinkScreen({ slug, db, onCopied, onCancel }: CopyLinkScreenProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const payload = await fetchCopyPayload(slug)
      const row = await saveCopy(db, payload as CopyPayload)
      onCopied(row)
    } catch (e) {
      if (e instanceof CopyNotAllowedError) setError(COPY_NOT_ALLOWED_MESSAGE)
      else if (e instanceof ShopNotFoundError) setError('Shop not found.')
      else if (e instanceof Error && e.name === 'ZodError') setError('This shop could not be copied.')
      else setError('We could not copy the shop. Check your connection and try again.')
      setBusy(false)
    }
  }

  return (
    <div
      className="retro-card font-body"
      role="dialog"
      aria-label="Make it mine"
      style={{ padding: 16, borderRadius: 0, fontSize: '1rem' }}
    >
      <h2 className="font-pixel" style={{ fontFamily: 'var(--font-pixel)', margin: '0 0 8px', fontSize: '1.25rem' }}>
        Make it mine
      </h2>
      <p style={{ margin: '0 0 8px' }}>
        You get a private copy of this shop. You can change it and publish it as your own.
      </p>
      <CopyScopeList />
      {error !== null && (
        <p role="alert" style={{ margin: '0 0 8px' }}>
          {error}
        </p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button
          type="button"
          className="retro-btn"
          disabled={busy}
          onClick={() => void confirm()}
          style={{ border: '2px solid #000', borderRadius: 6, minHeight: 44, fontFamily: 'var(--font-pixel)' }}
        >
          Make my copy
        </button>
        <button
          type="button"
          className="font-body"
          onClick={onCancel}
          style={{ minHeight: 44, background: 'transparent', border: 'none', textDecoration: 'underline', fontSize: '1rem', cursor: 'pointer' }}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
