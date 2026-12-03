// Feature: landing-themes-photos, Property 4: Gallery open is idempotent
// **Validates: Requirements 3.8, 3.9, 3.10**
import 'fake-indexeddb/auto'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { PocketStacksDB } from '../data/db'
import { GALLERY, openGalleryBusiness } from './gallery'

describe('Feature: landing-themes-photos, Property 4', () => {
  it('N taps leave one stack row and no image rows', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...GALLERY),
        fc.integer({ min: 1, max: 10 }),
        async (entry, n) => {
          const db = new PocketStacksDB(`p4-${Math.random()}`)
          try {
            for (let i = 0; i < n; i++) {
              expect(await openGalleryBusiness(db, entry)).toBe(entry.id)
            }
            expect(await db.stacks.where('id').equals(entry.id).count()).toBe(1)
            expect(await db.images.count()).toBe(0)
          } finally {
            db.close()
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
