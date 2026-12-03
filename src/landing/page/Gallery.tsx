import { useState } from 'react'
import type { PocketStacksDB } from '../../data/db'
import { GALLERY, openGalleryBusiness } from '../gallery'
import { SECTION_IDS } from './content'

export interface GalleryProps {
  db: PocketStacksDB
  /** A business was installed or opened. The Returning_Flag is already set by `openGalleryBusiness`. */
  onOpenStack: (stackId: string) => void
}

/** The existing four-business Gallery with its one-tap install, in the new layout (REQ-6.1, 6.2). */
export function Gallery({ db, onOpenStack }: GalleryProps) {
  const [error, setError] = useState<string | null>(null)
  const open = async (index: number) => {
    const entry = GALLERY[index]
    if (!entry) return
    setError(null)
    try {
      onOpenStack(await openGalleryBusiness(db, entry))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open this app. Please try again.')
    }
  }
  return (
    <section className="lp-section" aria-labelledby={SECTION_IDS.examples}>
      <h2 id={SECTION_IDS.examples} tabIndex={-1} className="lp-h2">
        Open a ready-made business
      </h2>
      <ul className="lp-grid">
        {GALLERY.map((g, i) => (
          <li key={g.id}>
            <button type="button" className="lp-card lp-card--button" onClick={() => void open(i)}>
              <span aria-hidden="true" className="lp-card__icon">
                {g.icon}
              </span>
              <span className="lp-card__title">{g.name}</span>
              <span className="lp-card__text">{g.description}</span>
            </button>
          </li>
        ))}
      </ul>
      {error !== null && (
        <p role="status" className="lp-note">
          {error}
        </p>
      )}
    </section>
  )
}
