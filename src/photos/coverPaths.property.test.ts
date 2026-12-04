// Feature: living-stack, Property 2: The cover never leaks and always survives backup
// **Validates: Requirements 4.5, 4.12, 4.13, 4.14**
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { exportBackup, importBackup } from '../data/backup'
import { PocketStacksDB, type ImageRow, type StackRow } from '../data/db'
import { StackSchema, type Stack } from '../schema/stack'
import { buildShareUrl } from '../share/stackShare'
import { buildOrderFormUrl } from '../share/orderForm'
import { decode } from '../share/codec'
import { buildCopyStack } from '../copy/makeItMine'
import { callAI } from '../ai/client'
import { createStorefrontService } from '../storefront/server/service'
import { MemoryAdapter } from '../storefront/server/memoryAdapter'

const RUNS = { numRuns: 100 }

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
const idArb = fc
  .array(fc.constantFrom(...ID_CHARS.split('')), { minLength: 22, maxLength: 30 })
  .map((a) => a.join(''))

// A cover id plus a random mix of product ids (some products have none); all distinct.
const scenarioArb = fc
  .uniqueArray(idArb, { minLength: 2, maxLength: 7 })
  .chain((ids) =>
    fc.tuple(
      fc.constant(ids[0]),
      fc.array(fc.boolean(), { minLength: ids.length - 1, maxLength: ids.length - 1 }).map((flags) =>
        flags.map((has, i) => (has ? ids[i + 1] : undefined)),
      ),
    ),
  )

function stackWith(cover: string, imageIds: (string | undefined)[]): Stack {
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
      copyPermission: true,
      coverImageId: cover,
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

function imageRow(id: string, stackId: string, n: number): ImageRow {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n % 256, 7])
  return {
    id,
    stackId,
    blob: new Blob([bytes as BlobPart], { type: 'image/jpeg' }),
    mimeType: 'image/jpeg',
    width: 10 + n,
    height: 20,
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

const freshDb = () => new PocketStacksDB(`cover-${Math.random()}`)

describe('cover privacy and backup (property)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('Feature: living-stack, Property 2: The cover never leaks and always survives backup', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ([cover, productIds]) => {
        const stack = stackWith(cover, productIds)
        const all = [cover, ...productIds.filter((x): x is string => x !== undefined)]
        const check = (text: string, label: string) => {
          expect(text, `${label} has coverImageId`).not.toContain('coverImageId')
          expect(text, `${label} has imageId`).not.toContain('imageId')
          for (const id of all) expect(text, `${label} leaks ${id}`).not.toContain(id)
        }

        // Share_Link
        const share = await buildShareUrl(stack, 'https://app.example/')
        expect(share.kind).toBe('url')
        if (share.kind === 'url') {
          const d = await decode(share.url.split('#')[1])
          expect(d.ok).toBe(true)
          if (d.ok) check(d.value, 'share link')
        }

        // Order-form link
        const order = await buildOrderFormUrl(stack, 'Orders', '911234567890', 'https://app.example/')
        const od = await decode(order.split('#')[1])
        expect(od.ok).toBe(true)
        if (od.ok) check(od.value, 'order form')

        // Local Copy_Stack
        check(JSON.stringify(buildCopyStack(stack)), 'local copy')

        // Server copy payload
        const service = createStorefrontService(new MemoryAdapter())
        const pub = await service.publish({ storefront: stack.storefront }, '1.1.1.1')
        expect(pub.status).toBe(201)
        const { slug } = pub.body as { slug: string }
        const copy = await service.getCopyPayload(slug)
        expect(copy.status).toBe(200)
        check(JSON.stringify(copy.body), 'server copy')

        // AI request
        let sent = ''
        vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
        vi.stubGlobal(
          'fetch',
          vi.fn(async (_u: unknown, init: RequestInit) => {
            sent = String(init.body)
            return new Response('{}', { status: 200 })
          }),
        )
        await callAI({ mode: 'edit', message: 'hi', stack }, 't')
        expect(sent).not.toBe('')
        check(sent, 'AI request')

        // Backup round trip keeps the cover reference and its Image_Row
        const source = freshDb()
        const row: StackRow = { id: 's1', name: stack.name, stack, createdAt: '2024-01-01T00:00:00.000Z' }
        await source.stacks.add(row)
        await source.images.bulkAdd(all.map((id, i) => imageRow(id, 's1', i)))
        const json = JSON.parse(await exportJson(source))
        const target = freshDb()
        await importBackup(new File([JSON.stringify(json)], 'b.json'), target)
        const restored = await target.stacks.get('s1')
        expect(restored?.stack.storefront?.coverImageId).toBe(cover)
        const img = await target.images.get(cover)
        const orig = await source.images.get(cover)
        expect(img).toBeDefined()
        expect(img!.stackId).toBe('s1')
        expect(img!.width).toBe(orig!.width)
        expect(img!.byteSize).toBe(orig!.byteSize)
        expect([...new Uint8Array(await img!.blob.arrayBuffer())]).toEqual([
          ...new Uint8Array(await orig!.blob.arrayBuffer()),
        ])
        source.close()
        target.close()
      }),
      RUNS,
    )
  }, 120_000)
})
