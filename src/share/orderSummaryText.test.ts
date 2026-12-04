/// <reference types="node" />
// Unit and render tests for the WhatsApp handoff (Requirements 12.2, 12.5, 12.6, 12.9, 12.10, 12.12, 12.14, 12.16, 16.7).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OrderConfirmation } from '../storefront/customerPage/OrderConfirmation'
import { CANONICAL_THEME_IDS, THEME_REGISTRY } from '../storefront/theme/themes'
import {
  buildOrderSummaryText,
  buildWhatsAppHandoffUrl,
  ORDER_SUMMARY_MAX_CHARS,
  type OrderSummaryInput,
} from './orderSummaryText'

const store = { shopName: 'Asha Bakes' }

function order(over: Partial<OrderSummaryInput> = {}): OrderSummaryInput {
  return {
    customerName: 'Ravi',
    lines: [{ name: 'Bread', quantity: 2, lineTotalMinorUnits: 5000 }],
    totalMinorUnits: 5000,
    currency: 'INR',
    ...over,
  }
}

function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const ch = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255)
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe('handoff link', () => {
  it('reduces the number to digits and builds the wa.me format', () => {
    const url = buildWhatsAppHandoffUrl('+91 (98765) 43-210', 'hi')
    expect(url).toBe('https://wa.me/919876543210?text=hi')
  })

  it('percent-encodes special characters and emoji in the text', () => {
    const text = 'a b&c=d?e#f/g\nh 🍞 é'
    const url = buildWhatsAppHandoffUrl('12345', text) as string
    expect(url.startsWith('https://wa.me/12345?text=')).toBe(true)
    const query = url.slice(url.indexOf('?text=') + 6)
    expect(query).not.toMatch(/[\s&=?#/\n🍞é]/u)
    expect(decodeURIComponent(query)).toBe(text)
  })

  it('hides for a missing number or one with fewer than 5 digits', () => {
    expect(buildWhatsAppHandoffUrl(undefined, 'x')).toBeNull()
    expect(buildWhatsAppHandoffUrl('', 'x')).toBeNull()
    expect(buildWhatsAppHandoffUrl('+1 (23) 4', 'x')).toBeNull()
    expect(buildWhatsAppHandoffUrl('1234', 'x')).toBeNull()
    expect(buildWhatsAppHandoffUrl('12345', 'x')).not.toBeNull()
  })
})

describe('buildOrderSummaryText', () => {
  it('contains shop, customer, product line, total and closing sentence', () => {
    const t = buildOrderSummaryText(order(), store)
    expect(t).toContain('Asha Bakes')
    expect(t).toContain('Name: Ravi')
    expect(t).toContain('2 x Bread - 50.00 INR')
    expect(t).toContain('Total: 50.00 INR')
    expect(t).toContain("I placed this order on Asha Bakes's page.")
  })

  it('includes phone, address and note only when typed', () => {
    const bare = buildOrderSummaryText(order({ phone: '  ', address: '', note: undefined }), store)
    expect(bare).not.toMatch(/Phone:|Address:|Note:/)
    const full = buildOrderSummaryText(order({ phone: '555', address: '1 Main St', note: 'No nuts' }), store)
    expect(full).toContain('Phone: 555')
    expect(full).toContain('Address: 1 Main St')
    expect(full).toContain('Note: No nuts')
  })

  it('truncates long orders to the limit and states how many lines were omitted', () => {
    const lines = Array.from({ length: 60 }, (_, i) => ({
      name: `Product number ${i} with a fairly long name`,
      quantity: 1,
      lineTotalMinorUnits: 100,
    }))
    const t = buildOrderSummaryText(order({ lines, totalMinorUnits: 6000 }), store)
    expect(t.length).toBeLessThanOrEqual(ORDER_SUMMARY_MAX_CHARS)
    const shown = t.split('\n').filter((l) => /^1 x Product /.test(l)).length
    expect(shown).toBeLessThan(60)
    expect(t).toContain(`+ ${60 - shown} more items not shown`)
    expect(t).toContain('Total: 60.00 INR')
  })

  it('does not mention omitted lines for a short order', () => {
    expect(buildOrderSummaryText(order(), store)).not.toContain('not shown')
  })
})

describe('OrderConfirmation render', () => {
  const html = (num: string | undefined, o = order()) =>
    renderToStaticMarkup(
      createElement(OrderConfirmation, { order: o, storefront: { shopName: 'Asha Bakes', whatsapp: num as string } }),
    )

  it('renders a safe link with the label and the already-placed note', () => {
    const out = html('+91 98765 43210')
    expect(out).toContain('Tell the shop on WhatsApp')
    expect(out).toContain('href="https://wa.me/919876543210?text=')
    expect(out).toContain('rel="noopener noreferrer"')
    expect(out).toContain('already placed')
    expect(out).toContain('ps-btn')
  })

  it('renders nothing for a missing or short number, or no storefront', () => {
    expect(html('1234')).toBe('')
    expect(html(undefined)).toBe('')
    expect(html('')).toBe('')
    expect(html('')).not.toContain('Tell the shop on WhatsApp')
expect(renderToStaticMarkup(createElement(OrderConfirmation, { order: order(), storefront: null }))).toBe('')
  })

  it('leaves the tracking display in place and only adds the handoff component', () => {
    const src = readFileSync(resolve(__dirname, '../storefront/customerPage/TrackingPage.tsx'), 'utf8')
    expect(src).toContain('<OrderConfirmation order={order} storefront={storefront} />')
    expect(src).toContain('TIMELINE_STEPS')
  })

  it('has a 44 px target and 4.5:1 contrast in every Theme', () => {
    const css = readFileSync(resolve(__dirname, '../storefront/customerPage/customerPage.css'), 'utf8')
    expect(css).toMatch(/\.ps-handoff__link\s*\{[^}]*min-height:\s*var\(--ps-tap-min\)/)
    expect(css).toMatch(/\.ps-btn\s*\{[^}]*color:\s*var\(--ps-color-on-primary\)/)
    expect(css).toMatch(/\.ps-btn\s*\{[^}]*background:\s*var\(--ps-color-primary\)/)
    for (const id of CANONICAL_THEME_IDS) {
      const v = THEME_REGISTRY[id].vars
      expect(parseFloat(v['--ps-tap-min']), id).toBeGreaterThanOrEqual(44)
      expect(contrast(v['--ps-color-on-primary'], v['--ps-color-primary']), id).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('orderSummaryText import purity', () => {
  it('imports only from src/schema/ and src/storefront/theme', () => {
    const src = readFileSync(resolve(__dirname, 'orderSummaryText.ts'), 'utf8')
    const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string)
    for (const s of specs) {
      expect(s, `import ${s}`).not.toMatch(/(^|\/)(ui|data|ai)(\/|$)|publisher/i)
      expect(s, `import ${s}`).toMatch(/^\.\.\/(schema\/|storefront\/theme)/)
    }
  })
})
