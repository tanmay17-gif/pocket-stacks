import { useEffect, useState } from 'react'
import type { PocketStacksDB } from '../data/db'
import { encodeQr } from '../engine/components/QrC'
import { getImage } from '../photos/imageStore'
import { saveStack } from '../data/repositories/stacksRepo'
import type { Stack, Storefront } from '../schema/stack'
import { UnauthorizedError } from '../storefront/api/storefrontClient'
import { PUBLISH_AGAIN_MESSAGE } from '../storefront/ordersInbox'
import {
  buildPublishSummary,
  confirmPublish,
  confirmUnpublish,
  confirmUpdate,
  hasNoAvailableProducts,
  uploadPhotosInUse,
} from '../storefront/publisher'
import { getPublication, savePublication, type Publication } from '../storefront/publicationStore'
import {
  UNPUBLISH_RESULT_MESSAGE,
  buildPublicLink,
  buildShareText,
  buildWhatsAppShareUrl,
} from '../storefront/shareLink'

import { publishErrorMessage } from './publishErrors'

function QrSvg({ value }: { value: string }) {
  const matrix = encodeQr(value)
  if (!matrix) return <p className="font-body">The QR code is not available. Share the link instead.</p>
  const quiet = 4
  const n = matrix.length + quiet * 2
  return (
    <svg
      viewBox={`0 0 ${n} ${n}`}
      role="img"
      aria-label="QR code of your shop link"
      shapeRendering="crispEdges"
      style={{ width: 200, maxWidth: '100%', background: '#fff' }}
    >
      <rect width={n} height={n} fill="#fff" />
      {matrix.flatMap((row, y) =>
        row.map((dark, x) =>
          dark ? <rect key={`${x}-${y}`} x={x + quiet} y={y + quiet} width={1} height={1} fill="#000" /> : null,
        ),
      )}
    </svg>
  )
}

export type PhotoRetryResult = { kind: 'done'; failedPhotoCount: number } | { kind: 'unauthorized' }

/** Re-runs the photo uploads of a published shop and records what reached the server (REQ-11.9, 11.10). */
export async function retryPhotoUpload(
  db: PocketStacksDB,
  stackId: string,
  storefront: Storefront,
): Promise<PhotoRetryResult> {
  const publication = await getPublication(db, stackId)
  if (!publication) return { kind: 'unauthorized' }
  const previous = publication.uploadedImageIds ?? []
  try {
    const { uploadedImageIds, failedCount } = await uploadPhotosInUse(
      db, publication.slug, publication.ownerToken, storefront, new Set(previous),
    )
    await savePublication(db, {
      ...publication,
      uploadedImageIds: [...new Set([...previous, ...uploadedImageIds])],
    })
    return { kind: 'done', failedPhotoCount: failedCount }
  } catch (e) {
    if (e instanceof UnauthorizedError) return { kind: 'unauthorized' }
    throw e
  }
}

function PhotoThumb({ db, imageId, name }: { db: PocketStacksDB; imageId: string; name: string }) {
  const [url, setUrl] = useState<string | undefined>()
  useEffect(() => {
    let live = true
    let created: string | undefined
    void getImage(db, imageId)
      .then((row) => {
        if (!live || !row) return
        created = URL.createObjectURL(row.blob)
        setUrl(created)
      })
      .catch(() => undefined)
    return () => {
      live = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [db, imageId])
  const box: React.CSSProperties = { width: 48, height: 48, border: '2px solid #000', objectFit: 'cover', background: '#eee' }
  return url ? <img src={url} alt={name} width={48} height={48} style={box} /> : <span style={{ ...box, display: 'inline-block' }} aria-hidden="true" />
}

/** Photo count, thumbnails and the public-and-removed notice (REQ-11.1, 11.2). */
export function PhotoSummary({
  db,
  photos,
  notice,
}: {
  db: PocketStacksDB
  photos: { imageId: string; productName: string }[]
  notice: string
}) {
  return (
    <div style={{ margin: '0 0 8px' }}>
      <p className="font-body" style={{ margin: '0 0 4px' }}>
        {photos.length === 1 ? '1 photo will become public' : `${photos.length} photos will become public`}
      </p>
      {photos.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 4 }}>
          {photos.map((p) => (
            <PhotoThumb key={p.imageId} db={db} imageId={p.imageId} name={p.productName} />
          ))}
        </div>
      )}
      <p className="font-body" style={{ margin: 0 }}>{notice}</p>
    </div>
  )
}

/** Count of photos not sent, with a retry action (REQ-11.9). */
export function PhotoFailure({ count, busy, onRetry }: { count: number; busy: boolean; onRetry: () => void }) {
  if (count <= 0) return null
  return (
    <div role="status" style={{ margin: '0 0 8px' }}>
      <p className="font-body" style={{ margin: '0 0 4px' }}>
        {count === 1 ? '1 photo could not be sent' : `${count} photos could not be sent`}
      </p>
      <button type="button" className="retro-btn" style={{ minHeight: 44 }} disabled={busy} onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

type Phase = 'loading' | 'summary' | 'published' | 'closed'

export const COPY_SWITCH_LABEL = 'Let others make a private copy of this shop'
export const COPY_OFF_NOTE =
  'Turning this off takes effect after your next Publish update. Copies that people already made stay with their makers.'

function CopySwitch({ checked, showNote, onChange }: { checked: boolean; showNote: boolean; onChange: (v: boolean) => void }) {
  return (
    <div style={{ margin: '0 0 8px' }}>
      <label className="font-body" style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 24, height: 24 }} />
        {COPY_SWITCH_LABEL}
      </label>
      {showNote && <p className="font-body" role="status" style={{ margin: 0 }}>{COPY_OFF_NOTE}</p>}
    </div>
  )
}

const panel: React.CSSProperties = {
  background: '#fff',
  border: '2px solid #000',
  boxShadow: '3px 3px 0 #000',
  padding: 12,
  marginBottom: 8,
}

export function PublishSheet({
  stack,
  stackId,
  db,
  onClose,
}: {
  stack: Stack
  stackId: string
  db: PocketStacksDB
  onClose: () => void
}) {
  const [phase, setPhase] = useState<Phase>('loading')
  const [publication, setPublication] = useState<Publication | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failedPhotos, setFailedPhotos] = useState(0)
  // Off by default, including for shops published before this feature (Requirement 13.3).
  const [allowCopy, setAllowCopy] = useState(stack.storefront?.copyPermission === true)
  const [turnedOff, setTurnedOff] = useState(false)

  useEffect(() => {
    let live = true
    void getPublication(db, stackId).then((p) => {
      if (!live) return
      setPublication(p)
      setPhase(p ? 'published' : 'summary')
    })
    return () => {
      live = false
    }
  }, [db, stackId])

  const storefront = stack.storefront
  // The stack that Publish and Update send carries the switch as it is now.
  const outgoing: Stack = storefront ? { ...stack, storefront: { ...storefront, copyPermission: allowCopy } } : stack

  const changeCopy = (value: boolean): void => {
    setAllowCopy(value)
    setTurnedOff(!value)
    void db.stacks.get(stackId).then((row) => {
      if (row?.stack.storefront) {
        return saveStack(db, { ...row, stack: { ...row.stack, storefront: { ...row.stack.storefront, copyPermission: value } } })
      }
    })
  }
  const appUrl = window.location.origin + window.location.pathname
  const link = publication ? buildPublicLink(appUrl, publication.slug) : ''

  const run = async (action: () => Promise<number | void>, next: Phase): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const failed = await action()
      setFailedPhotos(typeof failed === 'number' ? failed : 0)
      setPublication(await getPublication(db, stackId))
      setPhase(next)
    } catch (e) {
      setError(publishErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const retryPhotos = async (): Promise<void> => {
    if (!storefront) return
    setBusy(true)
    setError(null)
    try {
      const res = await retryPhotoUpload(db, stackId, storefront)
      if (res.kind === 'unauthorized') setError(PUBLISH_AGAIN_MESSAGE)
      else setFailedPhotos(res.failedPhotoCount)
    } catch (e) {
      setError(publishErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const body = (() => {
    if (!storefront) return <p className="font-body">This app has no shop to publish yet.</p>
    if (phase === 'loading') return <p className="font-body">Loading…</p>
    if (phase === 'closed') {
      return (
        <p className="font-body" role="status">
          {UNPUBLISH_RESULT_MESSAGE}
        </p>
      )
    }
    if (phase === 'published' && publication) {
      return (
        <>
          <p className="font-body" style={{ margin: '0 0 8px' }}>
            Your shop is live. Share this link with your customers:
          </p>
          <p className="font-body" style={{ wordBreak: 'break-all', margin: '0 0 8px' }}>
            <a href={link}>{link}</a>
          </p>
          <CopySwitch checked={allowCopy} showNote={!allowCopy} onChange={changeCopy} />
          <PhotoFailure count={failedPhotos} busy={busy} onRetry={() => void retryPhotos()} />
          <div style={{ marginBottom: 8 }}>
            <QrSvg value={link} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {canNativeShare && (
              <button
                type="button"
                className="retro-btn"
                style={{ minHeight: 44 }}
                onClick={() =>
                  void navigator
                    .share({ title: storefront.shopName, text: buildShareText(storefront.shopName, link), url: link })
                    .catch(() => undefined)
                }
              >
                SHARE
              </button>
            )}
            <button
              type="button"
              className="retro-btn"
              style={{ minHeight: 44 }}
              onClick={() => window.open(buildWhatsAppShareUrl(storefront.shopName, link), '_blank')}
            >
              WHATSAPP
            </button>
            <button
              type="button"
              className="retro-btn"
              style={{ minHeight: 44 }}
              disabled={busy}
              onClick={() => void run(async () => (await confirmUpdate(outgoing, db, stackId)).failedPhotoCount, 'published')}
            >
              UPDATE SHOP
            </button>
            <button
              type="button"
              className="retro-btn"
              style={{ minHeight: 44 }}
              disabled={busy}
              onClick={() => {
                if (!window.confirm('Close your shop? Customers will see that the shop is closed.')) return
                void run(() => confirmUnpublish(stack, db, stackId), 'closed')
              }}
            >
              CLOSE SHOP
            </button>
          </div>
        </>
      )
    }
    const summary = buildPublishSummary(storefront)
    if (hasNoAvailableProducts(storefront)) {
      return <p className="font-body">Add a product that is available before you publish.</p>
    }
    return (
      <>
        <p className="font-body" style={{ margin: '0 0 4px' }}>
          <strong>{summary.shopName}</strong>
        </p>
        {summary.tagline && <p className="font-body" style={{ margin: '0 0 4px' }}>{summary.tagline}</p>}
        {summary.whatsapp.trim() && (
          <p className="font-body" style={{ margin: '0 0 4px' }}>WhatsApp: {summary.whatsapp}</p>
        )}
        <p className="font-body" style={{ margin: '0 0 4px' }}>Currency: {summary.currency}</p>
        <ul className="font-body" style={{ margin: '0 0 8px', paddingLeft: 18 }}>
          {summary.products.map((p) => (
            <li key={p.id}>
              {p.emoji ? `${p.emoji} ` : ''}
              {p.name} ({p.category}){p.available ? '' : ' (unavailable)'}
            </li>
          ))}
        </ul>
        <p className="font-body" style={{ margin: '0 0 4px' }}>{summary.localRecordsNotice}</p>
        {summary.whatsappNotice && (
          <p className="font-body" style={{ margin: '0 0 8px' }}>{summary.whatsappNotice}</p>
        )}
        <CopySwitch checked={allowCopy} showNote={turnedOff} onChange={changeCopy} />
        <PhotoSummary db={db} photos={summary.photosInUsePreview} notice={summary.photoNotice} />
        <button
          type="button"
          className="retro-btn"
          style={{ minHeight: 44 }}
          disabled={busy}
          onClick={() => void run(async () => (await confirmPublish(outgoing, db, stackId)).failedPhotoCount, 'published')}
        >
          PUBLISH
        </button>
      </>
    )
  })()

  return (
    <div style={panel} role="dialog" aria-label="Publish shop">
      <h2 className="font-pixel" style={{ margin: '0 0 8px', fontSize: '1.1rem' }}>PUBLISH SHOP</h2>
      {body}
      {error && (
        <p role="alert" className="font-body" style={{ margin: '8px 0 0' }}>
          {error}
        </p>
      )}
      <div style={{ marginTop: 8 }}>
        <button type="button" className="retro-btn" style={{ minHeight: 44 }} onClick={onClose}>
          CLOSE
        </button>
      </div>
    </div>
  )
}
