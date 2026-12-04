import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { PocketStacksDB } from '../data/db'
import { saveImage } from '../photos/imageStore'
import { processPicture, type PhotoPipelineError, type PhotoPipelineResult } from '../photos/pipeline'

export const PHOTO_MESSAGES: Record<PhotoPipelineError | 'storage_full' | 'save_failed', string> = {
  not_an_image: 'That file is not a picture we can read. Try another photo.',
  too_large_source: 'That picture is too big (over 15 MB). Try a smaller one.',
  could_not_fit: 'We could not make that picture small enough. Try another photo.',
  storage_full: 'Your phone storage is full, so the photo could not be saved.',
  save_failed: 'The photo could not be saved. Nothing was changed.',
}

export type AttachPhotoResult = { ok: true; imageId: string } | { ok: false; message: string }

/**
 * Processes a picture on the device and stores it. Returns the new Image_Id, or a short message.
 * Never throws, and writes nothing to the draft: the caller only changes its state on `ok`.
 */
export async function attachPhoto(
  db: PocketStacksDB,
  stackId: string,
  file: File,
  process: (f: File) => Promise<PhotoPipelineResult> = processPicture,
): Promise<AttachPhotoResult> {
  let result: PhotoPipelineResult
  try {
    result = await process(file)
  } catch {
    return { ok: false, message: PHOTO_MESSAGES.not_an_image }
  }
  if (!result.ok) return { ok: false, message: PHOTO_MESSAGES[result.error] }
  const saved = await saveImage(db, stackId, result)
  if (!saved.ok) {
    return { ok: false, message: saved.error.kind === 'quota_exceeded' ? PHOTO_MESSAGES.storage_full : PHOTO_MESSAGES.save_failed }
  }
  return { ok: true, imageId: saved.id }
}

const BTN: CSSProperties = { minHeight: 44, minWidth: 44 }

export interface PhotoFieldProps {
  db: PocketStacksDB
  stackId: string
  productName: string
  /** `cover` labels the field for the shop cover photo. Defaults to `product`. */
  kind?: 'product' | 'cover'
  /** Current draft Image_Id, if any. */
  imageId: string | undefined
  /** Local blob: address of the current photo, when it is loaded. */
  photoUrl?: string
  /** Called with the new Image_Id, or undefined when the photo is removed. */
  onChange: (imageId: string | undefined) => void
}

/** Optional photo for one product: take or choose a picture, see a thumbnail, remove it. Makes no network call. */
export function PhotoField({ db, stackId, productName, kind = 'product', imageId, photoUrl, onChange }: PhotoFieldProps) {
  const cover = kind === 'cover'
  const takeRef = useRef<HTMLInputElement>(null)
  const chooseRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setBusy(true)
    setMessage('')
    const result = await attachPhoto(db, stackId, file)
    setBusy(false)
    if (result.ok) onChange(result.imageId)
    else setMessage(result.message)
  }

  return (
    <div data-photo-field={cover ? 'cover' : ''} style={{ marginBottom: 10 }}>
      {imageId !== undefined && photoUrl !== undefined ? (
        <img
          src={photoUrl}
          alt={cover ? (productName ? `Cover photo of ${productName}` : 'Cover photo') : productName ? `Photo of ${productName}` : 'Product photo'}
          style={{ display: 'block', width: '100%', height: 160, objectFit: 'contain', border: '2px solid #000', background: '#fff', marginBottom: 8 }}
        />
      ) : (
        <p style={{ border: '2px dashed #000', padding: 12, margin: '0 0 8px', textAlign: 'center', fontSize: 14 }}>
          {cover ? 'No cover photo yet. Add one for the top of your shop.' : 'No photo yet. Add one so customers can see this item.'}
        </p>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <button type="button" className="retro-btn" style={BTN} disabled={busy} onClick={() => takeRef.current?.click()}>
          {cover ? 'Take cover photo' : 'Take photo'}
        </button>
        <button type="button" className="retro-btn" style={BTN} disabled={busy} onClick={() => chooseRef.current?.click()}>
          {cover ? (imageId !== undefined ? 'Replace cover photo' : 'Choose cover photo') : 'Choose photo'}
        </button>
        {imageId !== undefined && (
          <button type="button" className="retro-btn" style={BTN} disabled={busy} onClick={() => onChange(undefined)}>
            {cover ? 'Remove cover photo' : 'Remove photo'}
          </button>
        )}
      </div>
      <input
        ref={takeRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        data-photo-input="take"
        onChange={(e) => void onFile(e.target)}
      />
      <input ref={chooseRef} type="file" accept="image/*" hidden data-photo-input="choose" onChange={(e) => void onFile(e.target)} />
      {message !== '' && (
        <p role="alert" style={{ fontSize: 13, margin: '6px 0 0' }}>
          {message}
        </p>
      )}
    </div>
  )
}
