import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildCsp } from '../../vite.config'
import { MAX_PHOTO_BYTES } from '../photos/constants'
import { createLocalDevApi, type StorageLike } from './localDevApi'

class FakeStorage implements StorageLike {
  data = new Map<string, string>()
  limit = Infinity
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new DOMException('full', 'QuotaExceededError')
    this.data.set(k, v)
  }
}

const IMG = 'A'.repeat(22)
const IMG2 = 'B'.repeat(22)
const jpeg = (n = 100) => {
  const b = new Uint8Array(n)
  b.set([0xff, 0xd8, 0xff, 0xe0])
  for (let i = 4; i < n; i++) b[i] = i % 251
  return b
}
const storefront = {
  shopName: 'Chai',
  themeId: 'classic',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 1500, category: 'Drinks', available: true }],
}
async function setup(storage = new FakeStorage()) {
  const { api } = createLocalDevApi({ storage, publicBaseUrl: 'http://x/' })
  const res = await api({ method: 'POST', path: '/storefronts', body: JSON.stringify({ storefront }) })
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  const pub = res.body as { slug: string; ownerToken: string }
  return { storage, api, pub }
}
const put = (api: ReturnType<typeof createLocalDevApi>['api'], slug: string, token: string, id: string, bytes: Uint8Array) =>
  api({ method: 'PUT', path: `/storefronts/${slug}/images/${id}`, ownerToken: token, bodyBytes: bytes, contentType: 'image/jpeg' })

describe('Content_Security_Policy img-src', () => {
  const imgSrc = (csp: string) => csp.split('; ').find((d) => d.startsWith('img-src'))
  it('allows self, data and blob only when no API URL is set', () => {
    const csp = buildCsp(undefined, undefined)
    expect(imgSrc(csp)).toBe("img-src 'self' data: blob:")
  })
  it('adds the API origin when configured', () => {
    const csp = buildCsp('https://api.example.com/prod', undefined)
    expect(imgSrc(csp)).toBe("img-src 'self' data: blob: https://api.example.com")
  })
  it('keeps script-src and font-src on self with no unsafe-eval', () => {
    const csp = buildCsp('https://api.example.com', undefined)
    expect(csp).toContain("script-src 'self';")
    expect(csp).toContain("font-src 'self';")
    expect(csp).not.toContain('unsafe-eval')
  })
})

describe('Local_Dev_API image routes', () => {
  it('stores a photo and serves it as a data address', async () => {
    const { api, pub } = await setup()
    expect((await put(api, pub.slug, pub.ownerToken, IMG, jpeg())).status).toBe(200)
    const res = await api({ method: 'GET', path: `/storefronts/${pub.slug}/images/${IMG}` })
    expect(res.status).toBe(200)
    expect((res.body as { url: string }).url.startsWith('data:image/jpeg;base64,')).toBe(true)
  })

  it('persists across a reload and is visible to a second tab', async () => {
    const { storage, api, pub } = await setup()
    await put(api, pub.slug, pub.ownerToken, IMG, jpeg())
    for (const tab of [createLocalDevApi({ storage }), createLocalDevApi({ storage })]) {
      const res = await tab.api({ method: 'GET', path: `/storefronts/${pub.slug}/images/${IMG}` })
      expect(res.status).toBe(200)
    }
    expect(storage.getItem('pocketstacks.localdev.v1')).toContain(`IMAGE#${IMG}`)
  })

  it('rejects a wrong owner token and deletes with the right one', async () => {
    const { api, pub } = await setup()
    expect((await put(api, pub.slug, 'wrong', IMG, jpeg())).status).toBe(401)
    await put(api, pub.slug, pub.ownerToken, IMG, jpeg())
    const del = await api({ method: 'DELETE', path: `/storefronts/${pub.slug}/images/${IMG}`, ownerToken: pub.ownerToken })
    expect(del.status).toBe(200)
    expect((await api({ method: 'GET', path: `/storefronts/${pub.slug}/images/${IMG}` })).status).toBe(404)
  })

  it('answers a quota failure with the limit error and keeps prior photos', async () => {
    const { storage, api, pub } = await setup()
    await put(api, pub.slug, pub.ownerToken, IMG, jpeg())
    const before = storage.getItem('pocketstacks.localdev.v1')
    storage.limit = (before ?? '').length + 10
    const res = await put(api, pub.slug, pub.ownerToken, IMG2, jpeg(MAX_PHOTO_BYTES))
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'limit_reached' })
    storage.limit = Infinity
    expect((await api({ method: 'GET', path: `/storefronts/${pub.slug}/images/${IMG}` })).status).toBe(200)
    expect((await api({ method: 'GET', path: `/storefronts/${pub.slug}/images/${IMG2}` })).status).toBe(404)
  })
})

describe('Local_Dev_API cover photo', () => {
  it('returns coverImageId in the public response and deletes the cover on unpublish', async () => {
    const storage = new FakeStorage()
    const { api } = createLocalDevApi({ storage, publicBaseUrl: 'http://x/' })
    const res = await api({
      method: 'POST',
      path: '/storefronts',
      body: JSON.stringify({ storefront: { ...storefront, coverImageId: IMG } }),
    })
    const pub = res.body as { slug: string; ownerToken: string }
    await put(api, pub.slug, pub.ownerToken, IMG, jpeg())
    const open = await api({ method: 'GET', path: `/storefronts/${pub.slug}` })
    expect((open.body as { storefront: { coverImageId?: string } }).storefront.coverImageId).toBe(IMG)
    const del = await api({ method: 'DELETE', path: `/storefronts/${pub.slug}`, ownerToken: pub.ownerToken })
    expect(del.status).toBe(200)
    expect((await api({ method: 'GET', path: `/storefronts/${pub.slug}/images/${IMG}` })).status).toBe(404)
  })
})

describe('shared image module', () => {
  it('localDevApi imports server/images and holds no copy of the checks', () => {
    const src = readFileSync(new URL('./localDevApi.ts', import.meta.url), 'utf8')
    expect(src).toMatch(/from '\.\/server\/images'/)
    expect(src).not.toContain('matchesMagicBytes')
    expect(src).not.toContain('MAX_PHOTO_BYTES')
  })
})
