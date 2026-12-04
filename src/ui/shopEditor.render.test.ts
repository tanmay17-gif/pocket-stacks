import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PocketStacksDB } from '../data/db'
import { StackSchema } from '../schema/stack'
import cafe from '../stacks/cafe.json'
import { ShopEditor } from './ShopEditor'

it('renders the café shop with every product and the save controls', () => {
  const stack = StackSchema.parse(cafe)
  const html = renderToStaticMarkup(
    createElement(ShopEditor, { stack, stackId: 'x', db: new PocketStacksDB('render-test'), onSaved: () => {}, onClose: () => {} }),
  )
  expect(html).toContain('Shop name')
  expect(html).toContain('WhatsApp number (optional)')
  expect(html).toContain('PRODUCTS (8/50)')
  expect(html).toContain('Espresso')
  expect(html).toContain('SOLD OUT')
  expect(html).toContain('+ ADD PRODUCT')
  expect(html).toContain('SAVE')
})
