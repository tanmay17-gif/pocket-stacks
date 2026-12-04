import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { StackSchema, type Storefront } from '../schema/stack'
import cafe from '../stacks/cafe.json'
import { CANONICAL_THEME_IDS, THEME_REGISTRY, THEME_VAR_NAMES } from '../storefront/theme/themes'
import { buildStorefrontPatch, draftToStorefront, storefrontToDraft } from '../storefront/shopEditor'
import { ShopEditor } from './ShopEditor'
import { ThemePicker } from './ThemePicker'
import { ThemePreview } from './ThemePreview'

afterEach(() => vi.restoreAllMocks())

const stack = StackSchema.parse(cafe)
const storefront = stack.storefront as Storefront

const picker = (value: string) => renderToStaticMarkup(createElement(ThemePicker, { value, onChange: () => {} }))

it('renders a radiogroup of five named options with swatches and 44px targets', () => {
  const html = picker('modern')
  expect(html).toContain('role="radiogroup"')
  expect(html.match(/role="radio"/g)).toHaveLength(5)
  for (const id of CANONICAL_THEME_IDS) {
    expect(html).toContain(THEME_REGISTRY[id].displayName)
    expect(html).toContain(`data-swatch="${id}"`)
  }
  expect(html.match(/min-height:44px/g)).toHaveLength(5)
  expect(html.match(/min-width:44px/g)).toHaveLength(5)
  expect(html.match(/aria-checked="true"/g)).toHaveLength(1)
  expect(html.match(/tabindex="0"/g)).toHaveLength(1)
})

it('shows the mapped option as selected for a legacy id', () => {
  const html = picker('warm')
  expect(html).toMatch(/aria-checked="true"[^>]*data-theme-option="cafe"/)
})

it('preview renders the draft with the real customer-page components and no network call', () => {
  const fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
  const draft: Storefront = { ...storefront, shopName: 'Unsaved Name', tagline: 'Unsaved tagline' }
  const started = performance.now()
  const html = renderToStaticMarkup(createElement(ThemePreview, { themeId: 'dark', draft }))
  expect(performance.now() - started).toBeLessThan(200)
  expect(fetchSpy).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
  expect(html).toContain('Unsaved Name')
  expect(html).toContain('Unsaved tagline')
  expect(html).toContain('Espresso')
  expect(html).toContain('ps-card')
  expect(html).toContain(`data-layout="${THEME_REGISTRY.dark.layout}"`)
  expect(html).toContain('overflow-y:auto')
  expect(html).toContain('overflow-x:hidden')
})

it('preview shows a local photo for a product with an image id', () => {
  const id = 'A'.repeat(22)
  const first = storefront.products[0]!
  const draft: Storefront = { ...storefront, products: [{ ...first, imageId: id }] }
  const html = renderToStaticMarkup(
    createElement(ThemePreview, { themeId: 'modern', draft, photos: new Map([[id, 'blob:http://x/1']]) }),
  )
  expect(html).toContain('src="blob:http://x/1"')
})

it('scopes theme variables to the preview container only', () => {
  const editor = renderToStaticMarkup(
    createElement(ShopEditor, { stack, stackId: 'x', db: new PocketStacksDB('picker-test'), onSaved: () => {}, onClose: () => {} }),
  )
  expect(editor).toContain('data-theme-preview')
  // Variables are set by ThemedRoot on its own element via style.setProperty, never in markup or on :root.
  for (const name of THEME_VAR_NAMES) expect(editor).not.toContain(name)
  const root = editor.slice(0, editor.indexOf('data-theme-preview'))
  expect(root).not.toContain('ps-root')
  expect(editor.match(/class="ps-root"/g)).toHaveLength(1)
})

it('saves the chosen theme in the single setStorefront patch with its inverse', () => {
  const draft = { ...storefrontToDraft(storefront), themeId: 'street', whatsapp: '919876543210' }
  const result = draftToStorefront(draft)
  expect(result.ok).toBe(true)
  if (!result.ok) return
  const change = buildStorefrontPatch({ ...storefront, whatsapp: '919876543210' }, result.storefront)
  expect(change?.patch).toMatchObject({ type: 'setStorefront', storefront: { themeId: 'street', whatsapp: '919876543210' } })
  expect(change?.inverse).toMatchObject({ type: 'setStorefront', storefront: { themeId: storefront.themeId } })
})
