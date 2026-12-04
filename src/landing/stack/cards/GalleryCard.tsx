import { useRef, useState } from 'react'
import { Illustration } from '../../../art/illustrations/Illustration'
import { galleryScene } from '../../../art/illustrations/galleryScene'
import './cards.css'
import type { PocketStacksDB } from '../../../data/db'
import { GALLERY, GALLERY_INSTALL_ERROR, openGalleryBusiness } from '../../gallery'

export const GALLERY_HEADING = 'Open a ready-made business'

export interface GalleryCardProps {
  db: PocketStacksDB
  /** A business was installed or opened. The Returning_Flag is already set by `openGalleryBusiness`. */
  onOpenStack: (stackId: string) => void
  /** Id of the heading. The Landing_Stack moves focus to it after a Flip. */
  headingId?: string
}

/**
 * Card 4. The four Gallery businesses. One tap installs a business, or opens it when it is already
 * installed, with no network request. `openGalleryBusiness` reads before it writes, so no second
 * copy is made; the in-flight guard stops a double tap from racing it (REQ-2.7).
 */
export function GalleryCard({ db, onOpenStack, headingId = 'ls-gallery-heading' }: GalleryCardProps) {
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const open = async (index: number) => {
    const entry = GALLERY[index]
    if (!entry || busy.current) return
    busy.current = true
    setError(null)
    try {
      onOpenStack(await openGalleryBusiness(db, entry))
    } catch (err) {
      setError(err instanceof Error ? err.message : GALLERY_INSTALL_ERROR)
    } finally {
      busy.current = false
    }
  }
  return (
    <div className="ls-card-body ls-gallery">
      <div className="ls-card__text">
        <h2 id={headingId} tabIndex={-1} className="ls-card-heading">
          {GALLERY_HEADING}
        </h2>
      </div>
      <ul className="ls-gallery__street ls-card__art">
        {GALLERY.map((g, i) => (
          <li key={g.id}>
            <button type="button" className="ls-gallery__shop" onClick={() => void open(i)}>
              <Illustration scene={galleryScene(g)} className="ls-gallery__scene" />
              <span className="ls-gallery__name">{g.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {error !== null && (
        <p role="status" className="ls-note">
          {error}
        </p>
      )}
    </div>
  )
}
export default GalleryCard
