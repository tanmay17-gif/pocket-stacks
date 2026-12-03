// Feature: landing-themes-photos — Properties 13, 14, 15 (backup and sharing of photos).
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { exportBackup, importBackup } from './backup'
import { PocketStacksDB, type ImageRow, type StackRow } from './db'
import { StackSchema, type Stack } from '../schema/stack'
import { buildShareUrl } from '../share/stackShare'
import { buildOrderFormUrl } from '../share/orderForm'
import { decode } from '../share/codec'
import { stripImageIds } from '../photos/stripPhotos'
import { MAX_PHOTO_BYTES } from '../photos/constants'

const RUNS = { numRuns: 100 }

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
const idArb = fc
  .array(fc.constantFrom(...ID_CHARS.split('')), { minLength: 22, maxLength: 30 })
  .map((a) => a.join(''))
const uniqueIdsArb = (min: number, max: number) =>
  fc.uniqueArray(idArb, { minLength: min, maxLength: max })

const mimeArb = fc.constantFrom('image/jpeg', 'image/webp') as fc.Arbitrary<
  'image/jpeg' | 'image/webp'
>

function validBytes(mime: string, tail: number[]): Uint8Array {
  const head =
    mime === 'image/jpeg'
      ? [0xff, 0xd8, 0xff, 0xe0]
      : [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]
  return new Uint8Array([...head, ...tail])
}

const tailArb = fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 0, maxLength: 64 })

interface RowSpec {
  mime: 'image/jpeg' | 'image/webp'
  tail: number[]
  width: number
  height: number
  createdAt: string
}
const rowSpecArb: fc.Arbitrary<RowSpec> = fc.record({
  mime: mimeArb,
  tail: tailArb,
  width: fc.integer({ min: 1, max: 600 }),
  height: fc.integer({ min: 1, max: 600 }),
  createdAt: fc.integer({ min: 0, max: 4_102_444_800_000 }).map((t) => new Date(t).toISOString()),
})

function stackWith(imageIds: (string | undefined)[]): Stack {
  return StackSchema.parse({
    schemaVersion: 1,
    name: 'Tea',
    version: 1,
    collections: { Orders: { fields: [{ name: 'item', type: 'text' }] } },
    cards: [{ id: 'home', title: 'Home', components: [{ type: 'text', content: 'hi' }] }],
    questions: [],
    storefront: {
      shopName: 'Shop',
      themeId: 'default',
      currency: 'INR',
      whatsapp: '911234567890',
      products: imageIds.map((imageId, i) => ({
        id: `p${i}`,
        name: `P${i}`,
        description: '',
        priceMinorUnits: 100,
        category: 'c',
        available: true,
        ...(imageId ? { imageId } : {}),
      })),
    },
  })
}

const stackRow = (id: string, stack: Stack): StackRow => ({
  id,
  name: stack.name,
  stack,
  createdAt: '2024-01-01T00:00:00.000Z',
})

function imageRow(id: string, stackId: string, spec: RowSpec): ImageRow {
  const bytes = validBytes(spec.mime, spec.tail)
  return {
    id,
    stackId,
    blob: new Blob([bytes as BlobPart], { type: spec.mime }),
    mimeType: spec.mime,
    width: spec.width,
    height: spec.height,
    byteSize: bytes.length,
    createdAt: spec.createdAt,
  }
}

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

const freshDb = () => new PocketStacksDB(`p-${Math.random()}`)
const file = (o: unknown) => new File([JSON.stringify(o)], 'b.json')

async function bytesOf(row: ImageRow): Promise<number[]> {
  return [...new Uint8Array(await row.blob.arrayBuffer())]
}

describe('backup and sharing of photos (properties)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('Feature: landing-themes-photos, Property 13: Backup round trip for Image_Rows', async () => {
    // **Validates: Requirements 10.12**
    await fc.assert(
      fc.asyncProperty(
        uniqueIdsArb(1, 5).chain((ids) =>
          fc.tuple(fc.constant(ids), fc.array(rowSpecArb, { minLength: ids.length, maxLength: ids.length })),
        ),
        async ([ids, specs]) => {
          const source = freshDb()
          await source.stacks.add(stackRow('s1', stackWith(ids)))
          const originals = ids.map((id, i) => imageRow(id, 's1', specs[i]))
          await source.images.bulkAdd(originals)
          const json = await exportJson(source)

          const target = freshDb()
          await importBackup(file(JSON.parse(json)), target)
          const restored = new Map((await target.images.toArray()).map((r) => [r.id, r]))
          expect(restored.size).toBe(originals.length)
          for (const o of originals) {
            const r = restored.get(o.id)!
            expect(r).toBeDefined()
            expect(r.stackId).toBe(o.stackId)
            expect(r.mimeType).toBe(o.mimeType)
            expect(r.width).toBe(o.width)
            expect(r.height).toBe(o.height)
            expect(r.byteSize).toBe(o.byteSize)
            expect(r.createdAt).toBe(o.createdAt)
            expect(await bytesOf(r)).toEqual(await bytesOf(o))
          }
        },
      ),
      RUNS,
    )
  })

  it('Feature: landing-themes-photos, Property 14: Backup restore rejects a file with any malformed Image_Row', async () => {
    // **Validates: Requirements 10.10**
    const axisArb = fc.constantFrom('badId', 'badMime', 'oversize', 'magic', 'badDims', 'badBase64')
    await fc.assert(
      fc.asyncProperty(
        fc.array(rowSpecArb, { minLength: 1, maxLength: 4 }),
        rowSpecArb,
        axisArb,
        fc.nat(3),
        async (goodSpecs, badSpec, axis, posSeed) => {
          const ids = Array.from({ length: goodSpecs.length + 1 }, (_, i) =>
            String(i).padStart(22, 'Z'),
          )
          const source = freshDb()
          await source.stacks.add(stackRow('s1', stackWith(ids)))
          await source.images.bulkAdd([
            ...goodSpecs.map((s, i) => imageRow(ids[i], 's1', s)),
            imageRow(ids[goodSpecs.length], 's1', badSpec),
          ])
          const backup = JSON.parse(await exportJson(source))
          const images = backup.images as Record<string, unknown>[]
          expect(images).toHaveLength(ids.length)

          // Corrupt exactly one entry, at a generated position.
          const bad = images[posSeed % images.length]
          const b64 = (a: number[]) => btoa(String.fromCharCode(...a))
          switch (axis) {
            case 'badId':
              bad.id = 'short'
              break
            case 'badMime':
              bad.mimeType = 'image/gif'
              break
            case 'badDims':
              bad.width = 0
              break
            case 'badBase64':
              bad.data = '!!not base64!!'
              break
            case 'oversize': {
              const a = new Array<number>(MAX_PHOTO_BYTES + 1).fill(0)
              a.splice(0, 3, 0xff, 0xd8, 0xff)
              bad.mimeType = 'image/jpeg'
              bad.data = b64(a)
              bad.byteSize = a.length
              break
            }
            case 'magic':
              bad.data = b64([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
              break
          }

          const target = freshDb()
          const keepSpec: RowSpec = { ...goodSpecs[0] }
          const keepId = 'K'.repeat(22)
          await target.stacks.add(stackRow('keep', stackWith([keepId])))
          await target.images.add(imageRow(keepId, 'keep', keepSpec))

          await expect(importBackup(file(backup), target)).rejects.toThrow()

          expect((await target.stacks.toArray()).map((s) => s.id)).toEqual(['keep'])
          const imgs = await target.images.toArray()
          expect(imgs.map((i) => i.id)).toEqual([keepId])
          expect(await bytesOf(imgs[0])).toEqual([...validBytes(keepSpec.mime, keepSpec.tail)])
          expect(await target.stackVersions.count()).toBe(0)
          expect(await target.records.count()).toBe(0)
        },
      ),
      RUNS,
    )
  })

  it('Feature: landing-themes-photos, Property 15: Share links, order forms and forks exclude every imageId and photo', async () => {
    // **Validates: Requirements 10.13**
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.option(idArb, { nil: undefined }), { minLength: 1, maxLength: 6 }),
        async (imageIds) => {
          const stack = stackWith(imageIds)
          const present = imageIds.filter((x): x is string => x !== undefined)

          const check = (text: string) => {
            expect(text).not.toContain('imageId')
            for (const id of present) expect(text).not.toContain(id)
          }

          const share = await buildShareUrl(stack, 'https://app.example/')
          expect(share.kind).toBe('url')
          if (share.kind === 'url') {
            const d = await decode(share.url.split('#')[1])
            expect(d.ok).toBe(true)
            if (d.ok) check(d.value)
          }

          const order = await buildOrderFormUrl(stack, 'Orders', '911234567890', 'https://app.example/')
          const od = await decode(order.split('#')[1])
          expect(od.ok).toBe(true)
          if (od.ok) check(od.value)

          const forked = stripImageIds(stack)
          check(JSON.stringify(forked))
          expect(forked.storefront?.products).toHaveLength(imageIds.length)
        },
      ),
      RUNS,
    )
  })
})
