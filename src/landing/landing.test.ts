// Starter_Stacks, Gallery and Returning_Flag (REQ-2.2, 2.4-2.6, 3.1-3.11, 17.5, 17.7).
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { importBackup } from '../data/backup'
import { saveStack } from '../data/repositories/stacksRepo'
import { StackSchema, loadStack } from '../schema/stack'
import { CANONICAL_THEME_IDS } from '../storefront/theme/themes'
import {
  GALLERY,
  GALLERY_INSTALL_ERROR,
  GalleryInstallError,
  openGalleryBusiness,
} from './gallery'
import {
  RETURNING_FLAG_KEY,
  deviceLooksUsed,
  ensureReturningFlag,
  hasReturningFlag,
  setReturningFlag,
} from './returningFlag'
import { STARTER_STACKS } from './starterStacks'

const freshDb = () => new PocketStacksDB(`t-${Math.random()}`)
const NEW_STARTERS = ['starter-salon', 'starter-grocery']

describe('Starter_Stacks', () => {
  it('every Starter_Stack validates with StackSchema', () => {
    for (const s of STARTER_STACKS) expect(() => StackSchema.parse(loadStack(s.module))).not.toThrow()
  })

  it('the Gallery has exactly four entries with name, description and icon', () => {
    expect(GALLERY).toHaveLength(4)
    for (const g of GALLERY) {
      expect(g.stackModule).toBeDefined()
      expect(g.name && g.description && g.icon).toBeTruthy()
    }
  })

  for (const id of NEW_STARTERS) {
    describe(id, () => {
      const stack = loadStack(STARTER_STACKS.find((s) => s.id === id)?.module)
      const sf = stack.storefront

      it('has 4 to 12 available products, a canonical theme and INR', () => {
        expect(sf).toBeDefined()
        const available = sf!.products.filter((p) => p.available)
        expect(available.length).toBeGreaterThanOrEqual(4)
        expect(sf!.products.length).toBeLessThanOrEqual(12)
        expect(CANONICAL_THEME_IDS).toContain(sf!.themeId)
        expect(sf!.currency).toBe('INR')
      })

      it('holds no phone number', () => {
        expect(sf!.whatsapp).toBe('')
        expect(stack.settings?.whatsapp ?? '').toBe('')
        expect(JSON.stringify(stack)).not.toMatch(/\d{8,}/)
      })

      it('holds no imageId', () => {
        expect(sf!.products.every((p) => p.imageId === undefined)).toBe(true)
        expect(JSON.stringify(stack)).not.toContain('imageId')
      })
    })
  }
})

describe('openGalleryBusiness', () => {
  it('installs once and is idempotent', async () => {
    const db = freshDb()
    const entry = GALLERY[2]!
    for (let i = 0; i < 3; i++) expect(await openGalleryBusiness(db, entry)).toBe(entry.id)
    expect(await db.stacks.count()).toBe(1)
    expect((await db.stacks.get(entry.id))?.name).toBe('Glow Salon')
  })

  it('opens an existing copy without overwriting it', async () => {
    const db = freshDb()
    const entry = GALLERY[3]!
    await openGalleryBusiness(db, entry)
    const row = (await db.stacks.get(entry.id))!
    await saveStack(db, { ...row, name: 'My renamed shop' })
    await openGalleryBusiness(db, entry)
    expect((await db.stacks.get(entry.id))?.name).toBe('My renamed shop')
  })

  it('shows a short message and writes nothing when install fails', async () => {
    const db = freshDb()
    const bad = { ...GALLERY[2]!, stackModule: { nonsense: true } }
    await expect(openGalleryBusiness(db, bad)).rejects.toBeInstanceOf(GalleryInstallError)
    await expect(openGalleryBusiness(db, bad)).rejects.toThrow(GALLERY_INSTALL_ERROR)
    expect(await db.stacks.count()).toBe(0)
    expect(await hasReturningFlag(db)).toBe(false)
  })
})

describe('Returning_Flag triggers', () => {
  it('is absent on a fresh device', async () => {
    expect(await hasReturningFlag(freshDb())).toBe(false)
  })

  it('setReturningFlag stores a settings row and keeps an existing value', async () => {
    const db = freshDb()
    await setReturningFlag(db)
    const first = (await db.settings.get(RETURNING_FLAG_KEY))?.value
    expect(first).toBeTruthy()
    await setReturningFlag(db)
    expect((await db.settings.get(RETURNING_FLAG_KEY))?.value).toBe(first)
  })

  it('opening a Gallery business sets it', async () => {
    const db = freshDb()
    await openGalleryBusiness(db, GALLERY[0]!)
    expect(await hasReturningFlag(db)).toBe(true)
  })

  describe('deviceLooksUsed', () => {
    const starterRow = async (id: string) => {
      const module = STARTER_STACKS.find((s) => s.id === id)!.module
      const stack = loadStack(module)
      return { id, name: stack.name, stack, createdAt: 'x' }
    }

    it('is false for no stacks or only unchanged starters', async () => {
      expect(deviceLooksUsed([], 0, 0, 0)).toBe(false)
      expect(deviceLooksUsed([await starterRow('starter-cafe')], 0, 0, 0)).toBe(false)
    })

    it('is true for a changed starter, a user stack, a record, a bill or a publication', async () => {
      const row = await starterRow('starter-salon')
      expect(deviceLooksUsed([{ ...row, stack: { ...row.stack, name: 'Edited' } }], 0, 0, 0)).toBe(true)
      expect(deviceLooksUsed([{ ...row, id: 'user-made' }], 0, 0, 0)).toBe(true)
      expect(deviceLooksUsed([], 1, 0, 0)).toBe(true)
      expect(deviceLooksUsed([], 0, 1, 0)).toBe(true)
      expect(deviceLooksUsed([], 0, 0, 1)).toBe(true)
    })
  })

  it('ensureReturningFlag sets it for a used device and not for an untouched one', async () => {
    const untouched = freshDb()
    const starter = STARTER_STACKS[0]!
    const stack = loadStack(starter.module)
    await saveStack(untouched, { id: starter.id, name: stack.name, stack, createdAt: 'x' })
    expect(await ensureReturningFlag(untouched)).toBe(false)
    expect(await hasReturningFlag(untouched)).toBe(false)

    const used = freshDb()
    await saveStack(used, { id: 'mine', name: stack.name, stack, createdAt: 'x' })
    expect(await ensureReturningFlag(used)).toBe(true)
    expect(await hasReturningFlag(used)).toBe(true)
  })

  describe('restoring a Backup_File', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('sets the flag when the backup carries none', async () => {
      vi.stubGlobal('window', { location: { reload() {} } })
      const db = freshDb()
      const stack = loadStack(STARTER_STACKS[2]!.module)
      const backup = {
        backupVersion: 1,
        createdAt: new Date().toISOString(),
        stacks: [{ id: 'a', name: stack.name, stack, createdAt: 'x' }],
        stackVersions: [],
        records: [],
        bills: [],
        imports: [],
        settings: [],
      }
      await importBackup(new File([JSON.stringify(backup)], 'b.json'), db)
      expect(await hasReturningFlag(db)).toBe(true)
    })

    it('keeps the backup\'s own flag value', async () => {
      vi.stubGlobal('window', { location: { reload() {} } })
      const db = freshDb()
      const backup = {
        backupVersion: 1,
        createdAt: new Date().toISOString(),
        stacks: [],
        stackVersions: [],
        records: [],
        bills: [],
        imports: [],
        settings: [{ key: RETURNING_FLAG_KEY, value: 'kept' }],
      }
      await importBackup(new File([JSON.stringify(backup)], 'b.json'), db)
      expect((await db.settings.get(RETURNING_FLAG_KEY))?.value).toBe('kept')
    })
  })
})
