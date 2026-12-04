/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { MAX_PHOTO_BYTES } from '../../photos/constants'
import type { OrderStoreAdapter } from './adapter'
import { runImageAdapterContract } from './imageAdapterContract'
import {
  MAX_IMAGES_PER_SHOP,
  deleteImage,
  getImage,
  putImage,
  type ImageServiceDeps,
} from './images'
import { MemoryAdapter } from './memoryAdapter'
import { createStorefrontService } from './service'

const BIG = { max: 1_000_000, windowSeconds: 600 }
const NOW = new Date('2025-06-01T12:00:00.000Z')
const RUNS = { numRuns: 100 }

const storefront = {
  shopName: 'Chai Corner',
  themeId: 'default',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [
    { id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true },
  ],
}

interface Shop {
  adapter: OrderStoreAdapter
  deps: ImageServiceDeps
  service: ReturnType<typeof createStorefrontService>
  slug: string
  token: string
}

async function newShop(over: Partial<ImageServiceDeps> = {}, adapter: OrderStoreAdapter = new MemoryAdapter()): Promise<Shop> {
  const service = createStorefrontService(adapter, { publishLimit: BIG, now: () => NOW })
  const pub = await service.publish({ storefront }, '1.1.1.1')
  const { slug, ownerToken } = pub.body as { slug: string; ownerToken: string }
  return {
    adapter,
    service,
    slug,
    token: ownerToken,
    deps: { adapter, now: () => NOW, ipLimit: BIG, shopLimit: BIG, ...over },
  }
}

// ── generators ───────────────────────────────────────────────────────────────
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split('')
const imageIdArb = fc.array(fc.constantFrom(...B64URL), { minLength: 22, maxLength: 64 }).map((a) => a.join(''))

const tailArb = (max: number) => fc.uint8Array({ minLength: 0, maxLength: max })

function jpeg(tail: Uint8Array): Uint8Array {
  return Uint8Array.from([0xff, 0xd8, 0xff, ...tail])
}
function webp(tail: Uint8Array): Uint8Array {
  return Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...tail])
}
const validPhotoArb = fc.oneof(
  tailArb(2000).map((t) => ({ mime: 'image/jpeg', bytes: jpeg(t) })),
  tailArb(2000).map((t) => ({ mime: 'image/webp', bytes: webp(t) })),
)

// ── Property 18 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 18: wrong Owner_Token always rejects an Image_Endpoint write', () => {
  // **Validates: Requirements 12.2, 12.3**
  it('answers one identical 401 and changes nothing', async () => {
    await fc.assert(
      fc.asyncProperty(
        validPhotoArb,
        imageIdArb,
        fc.oneof(fc.constant(undefined), fc.constant(''), fc.string(), fc.constant('x'.repeat(43))),
        fc.boolean(),
        async (photo, imageId, wrong, unknownShop) => {
          const { deps, slug, token } = await newShop()
          fc.pre(wrong !== token)
          const target = unknownShop ? 'nosuch-shop-abc123' : slug
          const put = await putImage(deps, target, imageId, wrong, photo.mime, photo.bytes, '2.2.2.2')
          const del = await deleteImage(deps, target, imageId, wrong, '2.2.2.2')
          for (const r of [put, del]) {
            expect(r.status).toBe(401)
            expect(r.body).toEqual({ error: 'unauthorized' })
          }
          expect(await deps.adapter.countImageItems(slug)).toBe(0)
          // The issued token works on the same input.
          expect((await putImage(deps, slug, imageId, token, photo.mime, photo.bytes, '2.2.2.2')).status).toBe(200)
          // A wrong-token delete leaves the stored photo in place.
          expect((await deleteImage(deps, slug, imageId, wrong, '2.2.2.2')).status).toBe(401)
          expect(await deps.adapter.countImageItems(slug)).toBe(1)
        },
      ),
      RUNS,
    )
  })
})

// ── Property 19 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 19: magic-byte, content-type and size gating', () => {
  // **Validates: Requirements 12.6, 12.7, 12.8, 12.9, 12.10**
  it('stores a photo only when size, Content-Type and magic bytes all agree', async () => {
    const contentTypeArb = fc.constantFrom(
      'image/jpeg',
      'image/webp',
      'IMAGE/JPEG',
      'image/jpeg; charset=binary',
      'image/png',
      'image/gif',
      'text/plain',
      'application/octet-stream',
      '',
    )
    const bodyArb = fc.oneof(
      validPhotoArb.map((p) => p.bytes),
      fc.uint8Array({ minLength: 0, maxLength: 300 }),
      fc.integer({ min: MAX_PHOTO_BYTES - 1, max: MAX_PHOTO_BYTES + 50 }).map((n) =>
        jpeg(new Uint8Array(n - 3)),
      ),
      fc.integer({ min: MAX_PHOTO_BYTES - 1, max: MAX_PHOTO_BYTES + 50 }).map((n) =>
        webp(new Uint8Array(n - 12)),
      ),
    )
    await fc.assert(
      fc.asyncProperty(contentTypeArb, bodyArb, imageIdArb, async (ct, bytes, imageId) => {
        const { deps, slug, token } = await newShop()
        const r = await putImage(deps, slug, imageId, token, ct, bytes, '3.3.3.3')
        const base = ct.split(';')[0].trim().toLowerCase()
        const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        const isWebp =
          bytes.length >= 12 &&
          [0x52, 0x49, 0x46, 0x46].every((v, i) => bytes[i] === v) &&
          [0x57, 0x45, 0x42, 0x50].every((v, i) => bytes[8 + i] === v)
        const typeOk = base === 'image/jpeg' || base === 'image/webp'
        const magicOk = (base === 'image/jpeg' && isJpeg) || (base === 'image/webp' && isWebp)
        const stored = await deps.adapter.getImageItem(slug, imageId)
        if (bytes.length === 0) {
          expect(r.status).toBe(400)
        } else if (bytes.length > MAX_PHOTO_BYTES) {
          expect(r.status).toBe(413)
        } else if (!typeOk) {
          expect(r.status).toBe(415)
        } else if (!magicOk) {
          expect(r.status).toBe(400)
        } else {
          expect(r.status).toBe(200)
        }
        if (r.status === 200) {
          expect(stored).toBeDefined()
          expect(stored!.byteSize).toBe(bytes.length)
          expect(stored!.mimeType).toBe(base)
        } else {
          expect(stored).toBeUndefined()
        }
      }),
      RUNS,
    )
  })
})

// ── Property 20 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 20: 50-photo-per-shop cap is exact', () => {
  // **Validates: Requirements 12.11**
  it('accepts exactly 51 distinct photos, rejects the 52nd, and still allows replace and delete', async () => {
    const photo = jpeg(Uint8Array.of(1, 2, 3))
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(imageIdArb, { minLength: MAX_IMAGES_PER_SHOP + 1, maxLength: MAX_IMAGES_PER_SHOP + 3 }),
        fc.nat({ max: MAX_IMAGES_PER_SHOP - 1 }),
        async (ids, replaceIdx) => {
          const { deps, slug, token } = await newShop()
          const put = (id: string) => putImage(deps, slug, id, token, 'image/jpeg', photo, '4.4.4.4')
          for (const id of ids.slice(0, MAX_IMAGES_PER_SHOP)) expect((await put(id)).status).toBe(200)
          expect(await deps.adapter.countImageItems(slug)).toBe(MAX_IMAGES_PER_SHOP)
          for (const extra of ids.slice(MAX_IMAGES_PER_SHOP)) {
            const r = await put(extra)
            expect(r.status).toBe(409)
            expect(r.body).toEqual({ error: 'limit_reached' })
          }
          expect(await deps.adapter.countImageItems(slug)).toBe(MAX_IMAGES_PER_SHOP)
          // Replacing an existing id is allowed at the cap and does not change the count.
          expect((await put(ids[replaceIdx])).status).toBe(200)
          expect(await deps.adapter.countImageItems(slug)).toBe(MAX_IMAGES_PER_SHOP)
          // Deleting one frees exactly one slot.
          await deleteImage(deps, slug, ids[0], token, '4.4.4.4')
          expect((await put(ids[MAX_IMAGES_PER_SHOP])).status).toBe(200)
          expect((await put(ids[0])).status).toBe(409)
        },
      ),
      RUNS,
    )
  }, 120_000)

  it('counts each shop separately', async () => {
    const a = await newShop()
    const b = await newShop({}, a.adapter)
    for (let i = 0; i < MAX_IMAGES_PER_SHOP; i++) {
      const id = String(i).padStart(22, 'a')
      await putImage(a.deps, a.slug, id, a.token, 'image/jpeg', jpeg(Uint8Array.of(1)), '5.5.5.5')
    }
    const r = await putImage(b.deps, b.slug, 'b'.repeat(22), b.token, 'image/jpeg', jpeg(Uint8Array.of(1)), '5.5.5.5')
    expect(r.status).toBe(200)
  })
})

// ── Property 21 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 21: image rate limiting threshold', () => {
  // **Validates: Requirements 12.14**
  it('allows exactly `max` writes per IP per window and rejects the rest with 429', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 1, max: 5 }),
        fc.constantFrom('put', 'delete'),
        async (max, over, op) => {
          const { deps, slug, token } = await newShop({ ipLimit: { max, windowSeconds: 600 } })
          const id = 'r'.repeat(22)
          const call = (ip: string) =>
            op === 'put'
              ? putImage(deps, slug, id, token, 'image/jpeg', jpeg(Uint8Array.of(1)), ip)
              : deleteImage(deps, slug, id, token, ip)
          const statuses: number[] = []
          for (let i = 0; i < max + over; i++) statuses.push((await call('9.9.9.9')).status)
          expect(statuses.slice(0, max).every((s) => s === 200)).toBe(true)
          expect(statuses.slice(max).every((s) => s === 429)).toBe(true)
          // Another IP is unaffected.
          expect((await call('8.8.8.8')).status).toBe(200)
          // A new window resets the counter.
          const later = { ...deps, now: () => new Date(NOW.getTime() + 601_000) }
          expect(
            (op === 'put'
              ? await putImage(later, slug, id, token, 'image/jpeg', jpeg(Uint8Array.of(1)), '9.9.9.9')
              : await deleteImage(later, slug, id, token, '9.9.9.9')
            ).status,
          ).toBe(200)
        },
      ),
      RUNS,
    )
  })

  it('limits per shop across different IPs', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), async (max) => {
        const { deps, slug, token } = await newShop({ shopLimit: { max, windowSeconds: 600 } })
        const statuses: number[] = []
        for (let i = 0; i < max + 2; i++) {
          statuses.push(
            (await putImage(deps, slug, 's'.repeat(22), token, 'image/jpeg', jpeg(Uint8Array.of(1)), `10.0.0.${i}`)).status,
          )
        }
        expect(statuses.slice(0, max).every((s) => s === 200)).toBe(true)
        expect(statuses.slice(max)).toEqual([429, 429])
      }),
      RUNS,
    )
  })

  it('counts rejected requests too, and rate limit wins over a wrong token', async () => {
    const { deps, slug } = await newShop({ ipLimit: { max: 2, windowSeconds: 600 } })
    const call = () => putImage(deps, slug, 't'.repeat(22), 'wrong', 'image/jpeg', jpeg(Uint8Array.of(1)), '7.7.7.7')
    expect((await call()).status).toBe(401)
    expect((await call()).status).toBe(401)
    expect((await call()).status).toBe(429)
  })
})

// ── Property 22 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 22: unpublished or missing photos are never readable', () => {
  // **Validates: Requirements 13.5, 13.6**
  it('answers 404 with no-store and no body for missing, malformed and closed-shop reads', async () => {
    await fc.assert(
      fc.asyncProperty(
        validPhotoArb,
        imageIdArb,
        imageIdArb,
        fc.string(),
        fc.option(fc.string(), { nil: undefined }),
        async (photo, id, otherId, junk, inm) => {
          fc.pre(id !== otherId)
          const { deps, slug, token } = await newShop()
          await putImage(deps, slug, id, token, photo.mime, photo.bytes, '6.6.6.6')
          const notFound = (r: Awaited<ReturnType<typeof getImage>>) => {
            expect(r.status).toBe(404)
            expect(r.headers['Cache-Control']).toBe('no-store')
            expect(r.body).toBeUndefined()
          }
          notFound(await getImage(deps, slug, otherId, inm)) // missing image
          notFound(await getImage(deps, 'nosuch-shop-abc123', id, inm)) // missing shop
          notFound(await getImage(deps, junk, id, inm)) // malformed slug
          notFound(await getImage(deps, slug, junk, inm)) // malformed id
          expect((await getImage(deps, slug, id, undefined)).status).toBe(200)
          // Closed shop: even a "stored" photo is not served, whatever If-None-Match says.
          await deps.adapter.putStorefront(
            { ...(await deps.adapter.getStorefront(slug))!, closed: true },
            { mustNotExist: false },
          )
          notFound(await getImage(deps, slug, id, inm))
          notFound(await getImage(deps, slug, id, '*'))
        },
      ),
      RUNS,
    )
  })
})

// ── Property 23 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 23: unpublish deletes every Image_Item and is safe to repeat', () => {
  // **Validates: Requirements 13.7, 13.8**
  it('leaves zero images and 404 reads, however often unpublish repeats', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(imageIdArb, { minLength: 0, maxLength: 8 }),
        fc.integer({ min: 1, max: 3 }),
        async (ids, repeats) => {
          const { deps, service, slug, token } = await newShop()
          const other = await newShop({}, deps.adapter)
          await putImage(other.deps, other.slug, 'o'.repeat(22), other.token, 'image/jpeg', jpeg(Uint8Array.of(1)), '1.0.0.1')
          for (const id of ids) {
            await putImage(deps, slug, id, token, 'image/jpeg', jpeg(Uint8Array.of(1)), '1.0.0.2')
          }
          expect(await deps.adapter.countImageItems(slug)).toBe(ids.length)
          for (let i = 0; i < repeats; i++) {
            expect((await service.unpublish(slug, token)).status).toBe(200)
            expect(await deps.adapter.countImageItems(slug)).toBe(0)
          }
          for (const id of ids) expect((await getImage(deps, slug, id, undefined)).status).toBe(404)
          // Another shop keeps its photos.
          expect(await deps.adapter.countImageItems(other.slug)).toBe(1)
        },
      ),
      RUNS,
    )
  })
})

// ── Property 24 ──────────────────────────────────────────────────────────────
describe('Feature: landing-themes-photos, Property 24: upload round trip', () => {
  // **Validates: Requirements 12.3, 13.3, 13.5**
  it('returns the stored bytes and type, with a stable ETag and a 304 for it', async () => {
    await fc.assert(
      fc.asyncProperty(validPhotoArb, imageIdArb, async (photo, imageId) => {
        const { deps, slug, token } = await newShop()
        const put = await putImage(deps, slug, imageId, token, photo.mime, photo.bytes, '1.2.3.4')
        expect(put.status).toBe(200)
        expect(put.body).toEqual({ imageId })
        const got = await getImage(deps, slug, imageId, undefined)
        expect(got.status).toBe(200)
        expect(got.headers['Content-Type']).toBe(photo.mime)
        expect(Array.from(got.body!)).toEqual(Array.from(photo.bytes))
        const etag = got.headers.ETag
        expect(etag).toMatch(/^"[0-9a-f]{64}"$/)
        expect((await getImage(deps, slug, imageId, undefined)).headers.ETag).toBe(etag)
        for (const inm of [etag, etag.slice(1, -1), `W/${etag}`, `"zzz", ${etag}`, '*']) {
          const cached = await getImage(deps, slug, imageId, inm)
          expect(cached.status).toBe(304)
          expect(cached.body).toBeUndefined()
        }
        // Replacing with different bytes changes the ETag.
        const changed = photo.mime === 'image/jpeg' ? jpeg(Uint8Array.of(...photo.bytes.slice(3), 7)) : webp(Uint8Array.of(...photo.bytes.slice(12), 7))
        await putImage(deps, slug, imageId, token, photo.mime, changed, '1.2.3.4')
        expect((await getImage(deps, slug, imageId, undefined)).headers.ETag).not.toBe(etag)
      }),
      RUNS,
    )
  })
})

// ── Unit tests ───────────────────────────────────────────────────────────────
describe('image endpoints: unit tests', () => {
  const photo = jpeg(Uint8Array.of(1, 2, 3, 4))

  it('serves 200 with the required headers', async () => {
    const { deps, slug, token } = await newShop()
    await putImage(deps, slug, 'h'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')
    const r = await getImage(deps, slug, 'h'.repeat(22), undefined)
    expect(r.status).toBe(200)
    expect(r.headers).toMatchObject({
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      'Content-Type': 'image/jpeg',
    })
  })

  it('serves 304 with caching headers and no Content-Type body', async () => {
    const { deps, slug, token } = await newShop()
    await putImage(deps, slug, 'h'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')
    const etag = (await getImage(deps, slug, 'h'.repeat(22), undefined)).headers.ETag
    const r = await getImage(deps, slug, 'h'.repeat(22), etag)
    expect(r.status).toBe(304)
    expect(r.headers.ETag).toBe(etag)
    expect(r.headers['Cache-Control']).toBe('public, max-age=86400')
    expect(r.body).toBeUndefined()
    expect((await getImage(deps, slug, 'h'.repeat(22), '"other"')).status).toBe(200)
  })

  it('serves 404 with no-store for a missing photo', async () => {
    const { deps, slug } = await newShop()
    const r = await getImage(deps, slug, 'm'.repeat(22), undefined)
    expect(r).toEqual({ status: 404, headers: { 'Cache-Control': 'no-store' } })
  })

  it('PUT is idempotent: repeating the same upload leaves one identical photo', async () => {
    const { deps, slug, token } = await newShop()
    for (let i = 0; i < 3; i++) {
      expect((await putImage(deps, slug, 'i'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')).status).toBe(200)
    }
    expect(await deps.adapter.countImageItems(slug)).toBe(1)
    expect(Array.from((await getImage(deps, slug, 'i'.repeat(22), undefined)).body!)).toEqual(Array.from(photo))
  })

  it('DELETE is idempotent and succeeds for a photo that never existed', async () => {
    const { deps, slug, token } = await newShop()
    await putImage(deps, slug, 'd'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')
    for (let i = 0; i < 3; i++) {
      const r = await deleteImage(deps, slug, 'd'.repeat(22), token, '1.1.1.1')
      expect(r).toEqual({ status: 200, body: { imageId: 'd'.repeat(22) } })
    }
    expect((await deleteImage(deps, slug, 'n'.repeat(22), token, '1.1.1.1')).status).toBe(200)
    expect((await getImage(deps, slug, 'd'.repeat(22), undefined)).status).toBe(404)
  })

  it('rejects malformed slug and imageId with 400 before any other check', async () => {
    const { deps, slug, token } = await newShop()
    expect((await putImage(deps, 'BAD SLUG', 'a'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')).status).toBe(400)
    expect((await putImage(deps, slug, 'short', token, 'image/jpeg', photo, '1.1.1.1')).status).toBe(400)
    expect((await deleteImage(deps, slug, 'short', token, '1.1.1.1')).status).toBe(400)
  })

  it('refuses a write to a closed shop', async () => {
    const { deps, service, slug, token } = await newShop()
    await service.unpublish(slug, token)
    const r = await putImage(deps, slug, 'c'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')
    expect(r.status).toBe(404)
    expect(await deps.adapter.countImageItems(slug)).toBe(0)
  })

  it('unpublish closes the shop and returns a retryable error when the image delete fails, then succeeds on retry', async () => {
    const memory = new MemoryAdapter()
    let fail = true
    const flaky: OrderStoreAdapter = new Proxy(memory, {
      get(target, prop, receiver) {
        if (prop === 'deleteAllImageItems') {
          return async (slug: string) => {
            if (fail) throw new Error('boom')
            return target.deleteAllImageItems(slug)
          }
        }
        const v = Reflect.get(target, prop, receiver)
        return typeof v === 'function' ? v.bind(target) : v
      },
    })
    const { deps, service, slug, token } = await newShop({}, flaky)
    await putImage(deps, slug, 'f'.repeat(22), token, 'image/jpeg', photo, '1.1.1.1')
    const first = await service.unpublish(slug, token)
    expect(first.status).toBe(503)
    expect(first.body).toEqual({ error: 'image_cleanup_failed' })
    // Shop is closed, so the photo is not served even though it still exists.
    expect((await memory.getStorefront(slug))!.closed).toBe(true)
    expect(await memory.countImageItems(slug)).toBe(1)
    expect((await getImage(deps, slug, 'f'.repeat(22), undefined)).status).toBe(404)
    fail = false
    expect((await service.unpublish(slug, token)).status).toBe(200)
    expect(await memory.countImageItems(slug)).toBe(0)
  })
})

describe('image endpoints: log-field scan', () => {
  // **Validates: Requirements 12.18, 12.19**
  it('images.ts contains no logging calls', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/storefront/server/images.ts'), 'utf8')
    expect(src).not.toMatch(/console\.|logger\./)
  })

  it('writes nothing to the console and never echoes the token, photo bytes or IP in a response', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    )
    try {
      const { deps, slug, token } = await newShop()
      const ip = '203.0.113.77'
      const bytes = jpeg(Uint8Array.of(5, 6, 7))
      const results = [
        await putImage(deps, slug, 'l'.repeat(22), token, 'image/jpeg', bytes, ip),
        await putImage(deps, slug, 'l'.repeat(22), 'wrong-token', 'image/jpeg', bytes, ip),
        await putImage(deps, slug, 'l'.repeat(22), token, 'image/png', bytes, ip),
        await deleteImage(deps, slug, 'l'.repeat(22), token, ip),
      ]
      const text = JSON.stringify(results)
      expect(text).not.toContain(token)
      expect(text).not.toContain('wrong-token')
      expect(text).not.toContain(ip)
      for (const s of spies) expect(s).not.toHaveBeenCalled()
    } finally {
      for (const s of spies) s.mockRestore()
    }
  })
})

runImageAdapterContract('MemoryAdapter', () => new MemoryAdapter())
