import { loadStack } from '../schema/stack'
import type { PocketStacksDB } from '../data/db'
import { getStack, saveStack } from '../data/repositories/stacksRepo'
import { STARTER_STACKS } from './starterStacks'
import { setReturningFlag } from './returningFlag'

export interface GalleryEntry {
  /** The fixed Dexie id the business is stored under. */
  id: string
  stackModule: unknown
  name: string
  description: string
  icon: string
}

const STARTERS_BY_ID = new Map(STARTER_STACKS.map((s) => [s.id, s.module]))

function entry(id: string, name: string, description: string, icon: string): GalleryEntry {
  return { id, stackModule: STARTERS_BY_ID.get(id), name, description, icon }
}

/** The four ready-made businesses, in a fixed order (REQ-3.1, 3.2). */
export const GALLERY: readonly GalleryEntry[] = [
  entry('starter-cafe', 'Café', 'Menu, sales and a shop for coffee and snacks', '☕'),
  entry('starter-tailor-tracker', 'Tailor', 'Orders, measurements and due dates', '🧵'),
  entry('starter-salon', 'Salon', 'Services, appointments and a booking shop', '💇'),
  entry('starter-grocery', 'Grocery', 'Daily items, sales and home orders', '🛒'),
]

/** Shown when installing a Gallery business fails (REQ-3.11). */
export const GALLERY_INSTALL_ERROR = 'Could not open this app. Please try again.'

export class GalleryInstallError extends Error {
  constructor() {
    super(GALLERY_INSTALL_ERROR)
    this.name = 'GalleryInstallError'
  }
}

/**
 * Installs the business if absent and returns its Dexie id. Reads before writing, so N calls
 * leave exactly one copy (REQ-3.8, 3.9, 3.10). Sets the Returning_Flag (REQ-2.2). Makes no
 * network request. Throws GalleryInstallError on any failure.
 */
export async function openGalleryBusiness(
  db: PocketStacksDB,
  galleryEntry: GalleryEntry,
): Promise<string> {
  try {
    if (!(await getStack(db, galleryEntry.id))) {
      const stack = loadStack(galleryEntry.stackModule)
      await saveStack(db, {
        id: galleryEntry.id,
        name: stack.name,
        stack,
        createdAt: new Date().toISOString(),
      })
    }
    await setReturningFlag(db)
    return galleryEntry.id
  } catch {
    throw new GalleryInstallError()
  }
}
