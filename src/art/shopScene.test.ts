import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { ShopScene } from './ShopScene.tsx'
import { SCENE_HEIGHT, SCENE_WIDTH, shopKind, shopScene, type ShopKind } from './shopScene'

describe('shopKind', () => {
  it('picks the kind from simple words in the name', () => {
    expect(shopKind('Corner Coffee House')).toBe('cafe')
    expect(shopKind('Café Lumière')).toBe('cafe')
    expect(shopKind("Asha's Tailors")).toBe('tailor')
    expect(shopKind('Glow Hair Salon')).toBe('salon')
    expect(shopKind('Green Grocers')).toBe('grocery')
    expect(shopKind('Corner Shop')).toBe('shop')
  })
  it('falls back to the categories when the name says nothing', () => {
    expect(shopKind('Number Nine', ['Pastry', 'Drinks'])).toBe('cafe')
    expect(shopKind('Number Nine', ['Fruit'])).toBe('grocery')
    expect(shopKind('Number Nine', [])).toBe('shop')
  })
  it('reads whole words only and lets the name win over categories', () => {
    expect(shopKind('Barbershop Classics')).toBe('shop')
    expect(shopKind('Hair Studio', ['Coffee'])).toBe('salon')
  })
  it('is deterministic', () => {
    expect(shopKind('Sunrise Bakery', ['Bread'])).toBe(shopKind('Sunrise Bakery', ['Bread']))
  })
})

describe('shopScene', () => {
  const kinds: ShopKind[] = ['cafe', 'tailor', 'salon', 'grocery', 'shop']
  it('draws the same rectangles every time, inside the grid', () => {
    for (const kind of kinds) {
      const a = shopScene(kind)
      expect(shopScene(kind)).toEqual(a)
      for (const r of a.rects) {
        expect(r.x).toBeGreaterThanOrEqual(0)
        expect(r.y).toBeGreaterThanOrEqual(0)
        expect(r.x + r.w).toBeLessThanOrEqual(SCENE_WIDTH)
        expect(r.y + r.h).toBeLessThanOrEqual(SCENE_HEIGHT)
        expect(r.w).toBeGreaterThan(0)
        expect(r.h).toBeGreaterThan(0)
      }
    }
  })
  it('gives each kind its own picture', () => {
    expect(new Set(kinds.map((k) => JSON.stringify(shopScene(k).rects))).size).toBe(kinds.length)
  })
})

describe('ShopScene', () => {
  it('renders hidden decorative SVG with no literal colour and no text', () => {
    const html = renderToStaticMarkup(createElement(ShopScene, { shopName: 'Glow Hair Salon' }))
    expect(html).toContain('data-scene="salon"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb|<text|<image/)
  })
})
