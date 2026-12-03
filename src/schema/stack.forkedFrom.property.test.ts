import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as fc from 'fast-check'
import { ZodError } from 'zod'
import { ForkedFromSchema, MAX_FORKED_FROM_DEPTH, StackSchema, StorefrontSchema, loadStack, type ForkedFrom, type Stack } from './stack'
import { CURRENT_SCHEMA_VERSION, migrate } from './migrations'
import { buildShareUrl } from '../share/stackShare'
import { decode } from '../share/codec'
import { exportBackup, importBackup } from '../data/backup'
import { PocketStacksDB } from '../data/db'

// Feature: landing-alerts-remix, Property 5: Family chain round trip
// **Validates: Requirements 14.3, 14.4, 14.7, 14.9, 13.3, 16.6**

const nameArb = fc.string({ minLength: 1, maxLength: 20 })
const levelArb = fc.record({ name: nameArb, version: fc.integer({ min: 1, max: 1000 }) })

/** A chain of 1 to 10 levels, each level nested under `from`. */
const chainArb: fc.Arbitrary<ForkedFrom> = fc
  .array(levelArb, { minLength: 1, maxLength: MAX_FORKED_FROM_DEPTH })
  .map((levels) => levels.reduceRight<ForkedFrom | undefined>((from, lvl) => (from ? { ...lvl, from } : lvl), undefined)!)

const chainOf = (n: number): ForkedFrom =>
  Array.from({ length: n }, (_, i) => ({ name: `s${i}`, version: 1 })).reduceRight<ForkedFrom | undefined>(
    (from, lvl) => (from ? { ...lvl, from } : lvl),
    undefined,
  )!

const baseStack = (forkedFrom?: ForkedFrom, extra: Record<string, unknown> = {}) => ({
  schemaVersion: CURRENT_SCHEMA_VERSION,
  name: 'Tea',
  version: 2,
  ...(forkedFrom ? { forkedFrom } : {}),
  collections: {},
  cards: [{ id: 'home', title: 'Home', components: [] }],
  questions: [],
  ...extra,
})

const storefront = (extra: Record<string, unknown> = {}) => ({
  shopName: 'Shop',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [],
  ...extra,
})

const freshDb = () => new PocketStacksDB(`fork-${Math.random()}`)

async function exportJson(db: PocketStacksDB): Promise<string> {
  let blob: Blob | undefined
  vi.stubGlobal('document', {
    createElement: () => ({ click() {}, style: {} }),
    body: { appendChild() {}, removeChild() {} },
  })
  vi.stubGlobal('window', { location: { reload() {} } })
  URL.createObjectURL = (b: Blob | MediaSource) => {
    blob = b as Blob
    return 'blob:x'
  }
  URL.revokeObjectURL = () => {}
  await exportBackup(db)
  return blob!.text()
}

describe('Feature: landing-alerts-remix, Property 5: Family chain round trip', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('survives JSON serialize and StackSchema parse', () => {
    fc.assert(
      fc.property(chainArb, (chain) => {
        const stack = StackSchema.parse(baseStack(chain))
        expect(StackSchema.parse(JSON.parse(JSON.stringify(stack))).forkedFrom).toEqual(chain)
      }),
      { numRuns: 100 },
    )
  })

  it('survives a Share_Link encode and decode', async () => {
    await fc.assert(
      fc.asyncProperty(chainArb, async (chain) => {
        const stack = StackSchema.parse(baseStack(chain))
        const res = await buildShareUrl(stack, 'https://x.test/')
        expect(res.kind).toBe('url')
        if (res.kind !== 'url') return
        const decoded = await decode(res.url.split('#')[1])
        expect(decoded.ok).toBe(true)
        if (!decoded.ok) return
        expect(StackSchema.parse(JSON.parse(decoded.value)).forkedFrom).toEqual(chain)
      }),
      { numRuns: 100 },
    )
  })

  it('survives a Backup_File export and import', async () => {
    await fc.assert(
      fc.asyncProperty(chainArb, async (chain) => {
        const stack: Stack = StackSchema.parse(baseStack(chain))
        const db = freshDb()
        await db.stacks.add({ id: 's1', name: stack.name, stack, createdAt: '2024-01-01T00:00:00.000Z' })
        const json = await exportJson(db)
        const target = freshDb()
        await importBackup(new File([json], 'b.json'), target)
        expect((await target.stacks.get('s1'))?.stack.forkedFrom).toEqual(chain)
        db.close()
        target.close()
      }),
      { numRuns: 100 },
    )
  })
})

describe('forkedFrom unit tests', () => {
  it('accepts the old shape { name, version } unchanged', () => {
    const old = { name: 'Tea', version: 3 }
    expect(ForkedFromSchema.parse(old)).toEqual(old)
    expect(StackSchema.parse(baseStack(old)).forkedFrom).toEqual(old)
  })

  it('accepts a 10-level chain and rejects an 11-level chain', () => {
    expect(() => StackSchema.parse(baseStack(chainOf(10)))).not.toThrow()
    expect(() => StackSchema.parse(baseStack(chainOf(11)))).toThrow(ZodError)
  })

  it('migrates an older schemaVersion to the current one, keeping the old forkedFrom', () => {
    const old = { ...baseStack({ name: 'Tea', version: 1 }), schemaVersion: 3 }
    const migrated = migrate(old, 3) as { schemaVersion: number }
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    const loaded = loadStack(old)
    expect(loaded.forkedFrom).toEqual({ name: 'Tea', version: 1 })
  })

  it('treats copyPermission as absent (false) for shops stored before this feature', () => {
    const before = loadStack({ ...baseStack(undefined, { storefront: storefront() }), schemaVersion: 3 })
    expect(before.storefront?.copyPermission ?? false).toBe(false)
    expect(before.storefront).not.toHaveProperty('copyPermission')
  })

  it('treats copyPermission as false when absent after this feature and keeps explicit values', () => {
    expect(StorefrontSchema.parse(storefront()).copyPermission ?? false).toBe(false)
    expect(StorefrontSchema.parse(storefront({ copyPermission: true })).copyPermission).toBe(true)
    expect(StorefrontSchema.parse(storefront({ copyPermission: false })).copyPermission).toBe(false)
  })
})
