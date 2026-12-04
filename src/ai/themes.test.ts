import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSystemPrompt, buildUserContent } from '../../infra/handler'
import { EXAMPLE_STACK, stackFormatText } from '../../infra/promptFormat'
import { StackSchema, type Product, type Stack } from '../schema/stack'
import { CANONICAL_THEME_IDS, THEME_REGISTRY } from '../storefront/theme/themes'
import { callAI } from './client'
import { editedMessage } from './messages'
import { stripImageIds } from './requestShape'
import { sanitizeCreatedStack, sanitizePatches } from './sanitize'
import type { PatchWithInverse } from './validate'

const PHOTO = 'AAAAAAAAAAAAAAAAAAAAAA' // 22 chars, valid Image_Id
const INVENTED = 'BBBBBBBBBBBBBBBBBBBBBB'

const product = (id: string, imageId?: string): Product => ({
  id, name: id, description: '', priceMinorUnits: 100, category: 'c', available: true, ...(imageId ? { imageId } : {}),
})
const stackWith = (themeId: string, products: Product[] = [product('tea', PHOTO), product('cake')]): Stack =>
  StackSchema.parse({
    ...EXAMPLE_STACK,
    storefront: { ...EXAMPLE_STACK.storefront, themeId, products },
  })
const setSf = (storefront: Stack['storefront'], previous: Stack['storefront']): PatchWithInverse =>
  ({ type: 'setStorefront', storefront, previous, inverse: { type: 'setStorefront', storefront: previous, previous: storefront } }) as PatchWithInverse

describe('theme text in the prompt', () => {
  it('lists the five ids with a use each, in both modes', () => {
    for (const mode of ['create', 'edit'] as const) {
      const p = buildSystemPrompt(mode)
      for (const id of CANONICAL_THEME_IDS) expect(p).toMatch(new RegExp(`- "${id}": \\S`))
      expect(p).not.toMatch(/themeId is one of "default"/)
    }
  })
  it('tells the AI it never sees or returns imageId, and the Product shape omits it', () => {
    for (const mode of ['create', 'edit'] as const) expect(buildSystemPrompt(mode)).toContain('You never see or return imageId')
    expect(stackFormatText()).not.toMatch(/Product = .*imageId/)
  })
  it('example stack uses a canonical theme', () => {
    expect(CANONICAL_THEME_IDS).toContain(EXAMPLE_STACK.storefront.themeId)
  })
})

describe('AI request payload', () => {
  const stack = stackWith('cafe')
  it('strips imageId from every product and keeps the rest', () => {
    const out = stripImageIds(stack)
    expect(JSON.stringify(out)).not.toContain('imageId')
    expect(out.storefront!.products.map((p) => p.id)).toEqual(['tea', 'cake'])
  })
  it('buildUserContent has no imageId, photo or records', () => {
    const text = buildUserContent({ mode: 'edit', message: 'hi', stack })
    expect(text).not.toContain('imageId')
    expect(text).not.toContain(PHOTO)
    expect(text).not.toMatch(/"records"|"blob"|data:image/)
  })
  describe('callAI', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    })
    it('sends only mode, message, stack (no imageId) and repair', async () => {
      vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
      const fetchMock = vi.fn(async () => Response.json({}))
      vi.stubGlobal('fetch', fetchMock)
      await callAI({ mode: 'edit', message: 'hi', stack }, 't')
      const sent = (fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body
      expect(Object.keys(JSON.parse(sent)).sort()).toEqual(['message', 'mode', 'stack'])
      expect(sent).not.toContain('imageId')
      expect(sent).not.toContain(PHOTO)
    })
  })
})

describe('theme sanitising', () => {
  it('maps legacy and unknown ids to canonical ids in a created stack', () => {
    expect(sanitizeCreatedStack(stackWith('warm'), 'x').storefront!.themeId).toBe('cafe')
    expect(sanitizeCreatedStack(stackWith('default'), 'x').storefront!.themeId).toBe('modern')
    expect(sanitizeCreatedStack(stackWith('neon-pink'), 'x').storefront!.themeId).toBe('modern')
    expect(sanitizeCreatedStack(stackWith('__proto__'), 'x').storefront!.themeId).toBe('modern')
  })
  it('a theme-only patch changes only themeId, and Undo restores the previous id', () => {
    const stack = stackWith('modern')
    const next = { ...stack.storefront!, themeId: 'Bold Street!' }
    const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'make it bolder', stack })
    if (out!.type !== 'setStorefront' || out!.inverse.type !== 'setStorefront') throw new Error('shape')
    expect(out.storefront!.themeId).toBe('modern')
    const sent = { ...stack.storefront!, themeId: 'street' }
    const [ok] = sanitizePatches([setSf(sent, stack.storefront)], { message: 'make it bolder', stack })
    if (ok!.type !== 'setStorefront' || ok!.inverse.type !== 'setStorefront') throw new Error('shape')
    expect({ ...ok.storefront!, themeId: 'x' }).toEqual({ ...stack.storefront!, themeId: 'x' })
    expect(ok.storefront!.themeId).toBe('street')
    expect(ok.previous!.themeId).toBe('modern')
    expect(ok.inverse.storefront!.themeId).toBe('modern')
    expect(ok.inverse.previous!.themeId).toBe('street')
  })
  it('sanitises a legacy id in previous and inverse too', () => {
    const stack = stackWith('warm')
    const next = { ...stack.storefront!, themeId: 'dark' }
    const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'dark please', stack })
    if (out!.type !== 'setStorefront' || out!.inverse.type !== 'setStorefront') throw new Error('shape')
    expect(out.previous!.themeId).toBe('cafe')
    expect(out.inverse.storefront!.themeId).toBe('cafe')
  })
})

describe('imageId handling', () => {
  it('keeps the existing imageId for unchanged ids and drops invented ones', () => {
    const stack = stackWith('modern')
    const aiProducts = [product('tea', INVENTED), product('cake', INVENTED), product('new', INVENTED)]
    const next = { ...stack.storefront!, products: aiProducts }
    const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'x', stack })
    if (out!.type !== 'setStorefront') throw new Error('shape')
    const byId = Object.fromEntries(out.storefront!.products.map((p) => [p.id, p.imageId]))
    expect(byId).toEqual({ tea: PHOTO, cake: undefined, new: undefined })
    expect(JSON.stringify(out)).not.toContain(INVENTED)
  })
  it('keeps the existing cover and removes an invented one (REQ-4.15)', () => {
    const base = stackWith('modern')
    const stack = { ...base, storefront: { ...base.storefront!, coverImageId: PHOTO } } as Stack
    const next = { ...stack.storefront!, coverImageId: INVENTED }
    const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'x', stack })
    if (out!.type !== 'setStorefront') throw new Error('shape')
    expect(out.storefront!.coverImageId).toBe(PHOTO)
    const { coverImageId: _c, ...without } = stack.storefront!
    const [out2] = sanitizePatches([setSf(without as Stack['storefront'], stack.storefront)], { message: 'x', stack })
    if (out2!.type !== 'setStorefront') throw new Error('shape')
    expect(out2.storefront!.coverImageId).toBe(PHOTO)
  })
  it('drops an invented cover from a created stack and from the request payload', () => {
    const made = stackWith('cafe')
    made.storefront!.coverImageId = INVENTED
    expect(sanitizeCreatedStack(made, 'x').storefront!.coverImageId).toBeUndefined()
    expect(JSON.stringify(stripImageIds(made))).not.toContain('coverImageId')
  })
  it('restores the photo when the AI left imageId out', () => {
    const stack = stackWith('modern')
    const next = { ...stack.storefront!, products: [product('tea')] }
    const [out] = sanitizePatches([setSf(next, stack.storefront)], { message: 'x', stack })
    if (out!.type !== 'setStorefront') throw new Error('shape')
    expect(out.storefront!.products[0]!.imageId).toBe(PHOTO)
  })
  it('drops every imageId from a created stack', () => {
    const made = stackWith('cafe', [product('a', INVENTED)])
    expect(sanitizeCreatedStack(made, 'x').storefront!.products[0]).not.toHaveProperty('imageId')
  })
})

describe('confirmation message names the theme', () => {
  for (const id of CANONICAL_THEME_IDS) {
    it(`names ${id}`, () => {
      const before = stackWith(id === 'modern' ? 'dark' : 'modern')
      const next = { ...before.storefront!, themeId: id }
      const msg = editedMessage([setSf(next, before.storefront)], before)
      expect(msg).toContain(THEME_REGISTRY[id].displayName)
    })
  }
  it('says nothing about a theme when it did not change', () => {
    const before = stackWith('cafe')
    const next = { ...before.storefront!, tagline: 'New' }
    expect(editedMessage([setSf(next, before.storefront)], before)).toBe('Applied 1 patch.')
  })
  it('treats a legacy id as its mapped theme (no change)', () => {
    const before = stackWith('warm')
    const next = { ...before.storefront!, themeId: 'cafe' }
    expect(editedMessage([setSf(next, before.storefront)], before)).toBe('Applied 1 patch.')
  })
})
