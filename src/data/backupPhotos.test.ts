// Backup and sharing of photos (REQ-10.9, 10.10, 10.11, 10.13, 10.14).
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportBackup, importBackup } from './backup'
import { PocketStacksDB, type ImageRow, type StackRow } from './db'
import { StackSchema, type Stack } from '../schema/stack'
import { buildShareUrl } from '../share/stackShare'
import { buildOrderFormUrl } from '../share/orderForm'
import { decode } from '../share/codec'
import { stripImageIds } from '../photos/stripPhotos'
import { savePublication, stripPublishState } from '../storefront/publicationStore'

const IMG_A = 'A'.repeat(22)
const IMG_B = 'B'.repeat(22)
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6])
const NOT_JPEG = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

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

function stackRow(id: string, stack: Stack): StackRow {
  return { id, name: stack.name, stack, createdAt: '2024-01-01T00:00:00.000Z' }
}

function imageRow(id: string, stackId: string, bytes: Uint8Array): ImageRow {
  return {
    id,
    stackId,
    blob: new Blob([bytes as BlobPart], { type: 'image/jpeg' }),
    mimeType: 'image/jpeg',
    width: 300,
    height: 300,
    byteSize: bytes.length,
    createdAt: '2024-01-01T00:00:00.000Z',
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

const freshDb = () => new PocketStacksDB(`t-${Math.random()}`)
const file = (o: unknown) => new File([JSON.stringify(o)], 'b.json')

describe('backup photos', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('exports only referenced rows and restores them equal', async () => {
    const db = freshDb()
    await db.stacks.add(stackRow('s1', stackWith([IMG_A, undefined])))
    await db.images.bulkAdd([imageRow(IMG_A, 's1', JPEG), imageRow(IMG_B, 's1', JPEG)])
    const json = await exportJson(db)
    const parsed = JSON.parse(json)
    expect(parsed.images.map((i: { id: string }) => i.id)).toEqual([IMG_A])

    const target = freshDb()
    await importBackup(file(parsed), target)
    const rows = await target.images.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe(IMG_A)
    expect(new Uint8Array(await rows[0].blob.arrayBuffer())).toEqual(JPEG)
    expect(rows[0].mimeType).toBe('image/jpeg')
  })

  it('carries the cover Image_Row and reference through backup and restore (REQ-4.14)', async () => {
    const db = freshDb()
    const stack = stackWith([IMG_A])
    stack.storefront!.coverImageId = IMG_B
    await db.stacks.add(stackRow('s1', stack))
    await db.images.bulkAdd([imageRow(IMG_A, 's1', JPEG), imageRow(IMG_B, 's1', JPEG)])
    const parsed = JSON.parse(await exportJson(db))
    expect(parsed.images.map((i: { id: string }) => i.id).sort()).toEqual([IMG_A, IMG_B])
    const target = freshDb()
    await importBackup(file(parsed), target)
    const restored = (await target.stacks.toArray())[0]!
    expect(restored.stack.storefront?.coverImageId).toBe(IMG_B)
    expect(await target.images.get(IMG_B)).toBeDefined()
  })
  it('restores a backup from before photos with no rows and no error', async () => {
    const db = freshDb()
    await db.stacks.add(stackRow('s1', stackWith([undefined])))
    const parsed = JSON.parse(await exportJson(db))
    expect(parsed.images).toBeUndefined()
    const target = freshDb()
    await target.images.add(imageRow(IMG_B, 'old', JPEG))
    await importBackup(file(parsed), target)
    expect(await target.images.count()).toBe(0)
    expect(await target.stacks.count()).toBe(1)
  })

  describe('atomic restore', () => {
    async function validBackup() {
      const db = freshDb()
      await db.stacks.add(stackRow('s1', stackWith([IMG_A])))
      await db.images.add(imageRow(IMG_A, 's1', JPEG))
      return JSON.parse(await exportJson(db))
    }
    async function seededTarget() {
      const target = freshDb()
      await target.stacks.add(stackRow('keep', stackWith([IMG_B])))
      await target.images.add(imageRow(IMG_B, 'keep', JPEG))
      return target
    }
    const big = (): string => {
      const bytes = new Uint8Array(40_961)
      bytes.set([0xff, 0xd8, 0xff])
      return btoa(String.fromCharCode(...bytes))
    }
    const cases: [string, (img: Record<string, unknown>) => void][] = [
      ['bad image id', (i) => (i.id = 'short')],
      ['unsupported mime type', (i) => (i.mimeType = 'image/gif')],
      ['over the size limit', (i) => ((i.data = big()), (i.byteSize = 40_961))],
      ['magic bytes mismatch', (i) => (i.data = btoa(String.fromCharCode(...NOT_JPEG)))],
    ]
    it.each(cases)('rejects the whole file on %s and leaves the DB unchanged', async (_n, mutate) => {
      const backup = await validBackup()
      backup.images.push({ ...backup.images[0] })
      backup.images[1].id = IMG_B
      mutate(backup.images[1])
      const target = await seededTarget()
      await expect(importBackup(file(backup), target)).rejects.toThrow()
      expect((await target.stacks.toArray()).map((s) => s.id)).toEqual(['keep'])
      expect((await target.images.toArray()).map((i) => i.id)).toEqual([IMG_B])
    })
  })
})

describe('share, order form and fork exclude photos (REQ-10.13)', () => {
  const stack = stackWith([IMG_A, IMG_B])

  it('share link payload has no imageId', async () => {
    const res = await buildShareUrl(stack, 'https://app.example/')
    expect(res.kind).toBe('url')
    if (res.kind !== 'url') return
    const decoded = await decode(res.url.split('#')[1])
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.value).not.toContain('imageId')
    expect(decoded.value).not.toContain(IMG_A)
  })

  it('order form payload has no imageId', async () => {
    const url = await buildOrderFormUrl(stack, 'Orders', '911234567890', 'https://app.example/')
    const decoded = await decode(url.split('#')[1])
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.value).not.toContain('imageId')
    expect(decoded.value).not.toContain(IMG_A)
  })

  it('share link and order form payloads carry no coverImageId (REQ-4.12)', async () => {
    const covered = stackWith([IMG_A])
    covered.storefront!.coverImageId = IMG_B
    const share = await buildShareUrl(covered, 'https://app.example/')
    if (share.kind !== 'url') throw new Error('expected url')
    const order = await buildOrderFormUrl(covered, 'Orders', '911234567890', 'https://app.example/')
    for (const url of [share.url, order]) {
      const decoded = await decode(url.split('#')[1])
      if (!decoded.ok) throw new Error('decode')
      expect(decoded.value).not.toContain('coverImageId')
      expect(decoded.value).not.toContain(IMG_B)
    }
  })
  it('stripImageIds removes coverImageId too', () => {
    const covered = stackWith([IMG_A])
    covered.storefront!.coverImageId = IMG_B
    expect(JSON.stringify(stripImageIds(covered))).not.toContain('coverImageId')
  })
  it('stripImageIds removes imageId at any depth (fork of an incoming stack)', () => {
    const forked = stripImageIds(stack)
    expect(JSON.stringify(forked)).not.toContain('imageId')
    expect(forked.storefront?.products).toHaveLength(2)
    expect(JSON.stringify(stack)).toContain('imageId') // input untouched
  })
})

describe('uploadedImageIds lives in PublicationRow (REQ-10.14)', () => {
  it('is stored with the publication and stripped from any stack copy', async () => {
    const db = freshDb()
    await savePublication(db, {
      stackId: 's1',
      slug: 'tea-shop-ab12cd',
      ownerToken: 'T'.repeat(43),
      publishedAt: '2024-01-01',
      uploadedImageIds: [IMG_A],
    })
    expect((await db.publications.get('s1'))?.uploadedImageIds).toEqual([IMG_A])
    const polluted = { ...stackWith([]), uploadedImageIds: [IMG_A] } as unknown as Stack
    expect(stripPublishState(polluted)).not.toHaveProperty('uploadedImageIds')
    expect(Object.keys(StackSchema.shape ?? {})).not.toContain('uploadedImageIds')
  })
})
