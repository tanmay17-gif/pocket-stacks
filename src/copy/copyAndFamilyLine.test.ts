// @vitest-environment happy-dom
// Unit and render tests for Make it mine and the Family_Line.
// Requirements: 13.5, 13.7, 13.13, 13.14, 14.2, 14.5, 14.8, 16.7, 16.8
import 'fake-indexeddb/auto'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB } from '../data/db'
import type { ForkedFrom, Stack } from '../schema/stack'
import { CustomerPage } from '../storefront/customerPage/CustomerPage'
import { createOrder, publish, setStorefrontTransport } from '../storefront/api/storefrontClient'
import { createLocalDevApi, type StorageLike } from '../storefront/localDevApi'
import { MemoryAdapter } from '../storefront/server/memoryAdapter'
import { createStorefrontService } from '../storefront/server/service'
import { CopyLinkScreen, COPY_NOT_ALLOWED_MESSAGE } from '../ui/CopyLinkScreen'
import { FamilyLine, familyLineText } from '../ui/FamilyLine'
import { SharePreviewCard } from '../ui/SharePreviewCard'
import { buildCopyStack, saveCopy } from './makeItMine'

class FakeStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
}

const product = (id: string) => ({
  id,
  name: `Item ${id}`,
  description: '',
  priceMinorUnits: 1000,
  category: 'Food',
  available: true,
  imageId: 'ZQIabcdefghijklmnopqrstuvw',
})
const storefront = (copyPermission?: boolean) => ({
  shopName: 'Chai Corner',
  tagline: 'Fresh',
  themeId: 'classic',
  currency: 'INR',
  whatsapp: '911234567890',
  products: [product('p1'), product('p2')],
  ...(copyPermission === undefined ? {} : { copyPermission }),
})

const stack = (over: Record<string, unknown> = {}): Stack =>
  ({
    schemaVersion: 1,
    name: 'Chai',
    version: 2,
    collections: {},
    cards: [{ id: 'home', title: 'Home', components: [] }],
    questions: [],
    ...over,
  }) as unknown as Stack

let n = 0
const newDb = () => new PocketStacksDB(`copy-unit-${n++}-${Math.random()}`)

let host: HTMLDivElement
let root: Root | undefined
async function mount(node: Parameters<Root['render']>[0]) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(node))
}
async function click(el: Element | null | undefined) {
  if (!el) throw new Error('element not found')
  await act(async () => (el as HTMLElement).click())
}
const buttonByText = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  setStorefrontTransport(undefined)
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

describe('copy route (Requirement 13.5, 13.8)', () => {
  async function shop(copyPermission?: boolean) {
    const service = createStorefrontService(new MemoryAdapter())
    const res = await service.publish({ storefront: storefront(copyPermission) }, '1.1.1.1')
    return { service, slug: (res.body as { slug: string }).slug }
  }

  it('answers 403 with no payload when copy is off or unset', async () => {
    for (const flag of [undefined, false]) {
      const { service, slug } = await shop(flag)
      expect(await service.getCopyPayload(slug)).toEqual({ status: 403, body: { error: 'copy_not_allowed' } })
    }
  })

  it('answers 404 for an unknown or malformed slug', async () => {
    const { service } = await shop(true)
    expect((await service.getCopyPayload('nope-abcdef')).status).toBe(404)
    expect((await service.getCopyPayload('!!')).status).toBe(404)
  })

  it('returns only the Copy_Payload fields when copy is on', async () => {
    const { service, slug } = await shop(true)
    const res = await service.getCopyPayload(slug)
    expect(res.status).toBe(200)
    const body = res.body as Record<string, unknown> & { storefront: Record<string, unknown> & { products: object[] } }
    expect(Object.keys(body).sort()).toEqual(
      ['cards', 'collections', 'name', 'questions', 'settings', 'storefront', 'version'].sort(),
    )
    expect(Object.keys(body.storefront).sort()).toEqual(
      ['currency', 'products', 'shopName', 'tagline', 'themeId'].sort(),
    )
    const json = JSON.stringify(body)
    for (const secret of ['911234567890', 'ZQIabcdefghijklmnopqrstuvw', slug, 'imageId', 'whatsapp']) {
      expect(json).not.toContain(secret)
    }
    expect(body.storefront.products).toHaveLength(2)
    // The payload is accepted by buildCopyStack.
    expect(buildCopyStack(body as never).storefront?.whatsapp).toBe('')
  })

  it('the Local_Dev_API gives the same 403 and payload', async () => {
    const api = createLocalDevApi({ storage: new FakeStorage() }).api
    setStorefrontTransport(api)
    const off = await publish(storefront(false) as never)
    const on = await publish(storefront(true) as never)
    const { fetchCopyPayload, CopyNotAllowedError } = await import('../storefront/api/storefrontClient')
    await expect(fetchCopyPayload(off.slug)).rejects.toBeInstanceOf(CopyNotAllowedError)
    const payload = (await fetchCopyPayload(on.slug)) as { storefront: { products: object[] } }
    expect(payload.storefront.products).toHaveLength(2)
    expect(JSON.stringify(payload)).not.toContain('911234567890')
  })
})

describe('confirmation before any write (Requirement 13.7)', () => {
  it('SharePreviewCard writes nothing until the copy is confirmed', async () => {
    const db = newDb()
    const onCopied = vi.fn()
    await mount(createElement(SharePreviewCard, { stack: stack(), db, onAdd: vi.fn(), onCopied, onDismiss: vi.fn() }))

    await click(buttonByText('Make it mine'))
    expect(host.textContent).toContain('What is copied')
    expect(host.textContent).toContain('What is not copied')
    expect(await db.stacks.count()).toBe(0)
    expect(onCopied).not.toHaveBeenCalled()

    await click(buttonByText('Make my copy'))
    await vi.waitFor(() => expect(onCopied).toHaveBeenCalledTimes(1))
    expect(await db.stacks.count()).toBe(1)
    expect((await db.stacks.toArray())[0].stack.forkedFrom).toEqual({ name: 'Chai', version: 2 })
    db.close()
  })

  it('CopyLinkScreen fetches and saves nothing until confirmed, and shows the 403 message', async () => {
    const db = newDb()
    const api = createLocalDevApi({ storage: new FakeStorage() }).api
    const spy = vi.fn(api)
    setStorefrontTransport(spy)
    const pub = await publish(storefront(false) as never)
    spy.mockClear()

    const onCopied = vi.fn()
    await mount(createElement(CopyLinkScreen, { slug: pub.slug, db, onCopied, onCancel: vi.fn() }))
    expect(spy).not.toHaveBeenCalled()
    expect(host.textContent).toContain('What is not copied')

    await click(buttonByText('Make my copy'))
    await vi.waitFor(() => expect(host.textContent).toContain(COPY_NOT_ALLOWED_MESSAGE))
    expect(spy).toHaveBeenCalledTimes(1)
    expect(onCopied).not.toHaveBeenCalled()
    expect(await db.stacks.count()).toBe(0)
    db.close()
  })

  it('CopyLinkScreen saves one private copy when copy is allowed', async () => {
    const db = newDb()
    setStorefrontTransport(createLocalDevApi({ storage: new FakeStorage() }).api)
    const pub = await publish(storefront(true) as never)
    const onCopied = vi.fn()
    await mount(createElement(CopyLinkScreen, { slug: pub.slug, db, onCopied, onCancel: vi.fn() }))
    await click(buttonByText('Make my copy'))
    await vi.waitFor(() => expect(onCopied).toHaveBeenCalledTimes(1))
    const rows = await db.stacks.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0].stack.storefront?.whatsapp).toBe('')
    expect(await db.publications.count()).toBe(0)
    db.close()
  })
})

describe('schema failure saves nothing (Requirement 13.14)', () => {
  it('saveCopy throws and writes no row when the result is not a valid Stack', async () => {
    const db = newDb()
    const bad = stack({ cards: [] , collections: 'oops' })
    expect(() => buildCopyStack(bad)).toThrow()
    await expect(saveCopy(db, bad)).rejects.toThrow()
    expect(await db.stacks.count()).toBe(0)
    db.close()
  })

  it('SharePreviewCard shows an error and writes nothing for an invalid Stack', async () => {
    const db = newDb()
    const onAdd = vi.fn()
    await mount(
      createElement(SharePreviewCard, { stack: stack({ collections: 'oops' }), db, onAdd, onDismiss: vi.fn() }),
    )
    await click(buttonByText('Add to my apps'))
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull())
    expect(onAdd).not.toHaveBeenCalled()
    expect(await db.stacks.count()).toBe(0)
    db.close()
  })
})

describe('name collision rename (Requirement 13.13)', () => {
  it('renames to "(copy)" and then "(copy 2)" when the name is taken', async () => {
    expect(buildCopyStack(stack(), ['Chai']).name).toBe('Chai (copy)')
    expect(buildCopyStack(stack(), ['Chai', 'Chai (copy)']).name).toBe('Chai (copy 2)')
    expect(buildCopyStack(stack(), ['Other']).name).toBe('Chai')
  })

  it('saveCopy twice keeps both rows with different names and leaves the first untouched', async () => {
    const db = newDb()
    const first = await saveCopy(db, stack())
    const second = await saveCopy(db, stack())
    expect(first.name).toBe('Chai')
    expect(second.name).toBe('Chai (copy)')
    expect((await db.stacks.get(first.id))?.name).toBe('Chai')
    db.close()
  })
})

describe('Family_Line text (Requirements 14.2, 14.5)', () => {
  const chain = (levels: number): ForkedFrom => {
    let node: ForkedFrom | undefined
    for (let i = levels; i >= 1; i--) node = { name: `A${i}`, version: i, ...(node ? { from: node } : {}) }
    return node!
  }

  it('is undefined with no source', () => {
    expect(familyLineText(undefined)).toBeUndefined()
  })
  it('names the one source', () => {
    expect(familyLineText(chain(1))).toBe('Made from A1 v1')
  })
  it('names the source and two ancestors for 3', () => {
    expect(familyLineText(chain(3))).toBe('Made from A1 v1, from A2 v2, A3 v3')
  })
  it('names the source, three ancestors and "and N more" for 5', () => {
    expect(familyLineText(chain(5))).toBe('Made from A1 v1, from A2 v2, A3 v3, A4 v4 and 1 more')
  })
  it('renders an HTML-looking name as plain text', () => {
    const evil = '<img src=x onerror=alert(1)><b>bold</b>'
    const html = renderToStaticMarkup(createElement(FamilyLine, { forkedFrom: { name: evil, version: 1 } }))
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;img')
  })
  it('renders no element in the DOM for an HTML-looking name', async () => {
    await mount(createElement(FamilyLine, { forkedFrom: { name: '<b>x</b><img src=y>', version: 1 } }))
    expect(host.querySelector('img')).toBeNull()
    expect(host.querySelector('b')).toBeNull()
    expect(host.querySelector('[data-testid="family-line"]')?.textContent).toBe('Made from <b>x</b><img src=y> v1')
  })
  it('renders nothing without a source', () => {
    expect(renderToStaticMarkup(createElement(FamilyLine, { forkedFrom: undefined }))).toBe('')
  })
})

describe('public pages show no Family_Line and no editing control (Requirement 14.8)', () => {
  it('CustomerPage and TrackingPage render neither', async () => {
    setStorefrontTransport(createLocalDevApi({ storage: new FakeStorage() }).api)
    const pub = await publish(storefront(true) as never)

    history.replaceState(null, '', `/?s=${pub.slug}`)
    await mount(createElement(CustomerPage))
    await vi.waitFor(() => expect(host.textContent).toContain('Chai Corner'))
    expect(host.querySelector('[data-testid="family-line"]')).toBeNull()
    expect(host.textContent).not.toMatch(/Made from/)
    expect(host.querySelector('input[type="text"], textarea, [contenteditable="true"]')).toBeNull()
    expect(buttonByText('Edit')).toBeUndefined()

    const order = await createOrder(pub.slug, {
      clientRequestId: crypto.randomUUID(),
      customerName: 'Asha',
      phone: '9876543210',
      lines: [{ productId: 'p1', quantity: 1 }],
    } as never)
    await act(async () => root!.unmount())
    root = undefined
    host.remove()
    history.replaceState(null, '', `/?s=${pub.slug}&o=${order.orderId}`)
    await mount(createElement(CustomerPage))
    await vi.waitFor(() => expect(host.textContent).toMatch(/new|Order/i))
    expect(host.querySelector('[data-testid="family-line"]')).toBeNull()
    expect(host.textContent).not.toMatch(/Made from/)
    expect(host.querySelector('input, textarea, [contenteditable="true"]')).toBeNull()
  })
})
