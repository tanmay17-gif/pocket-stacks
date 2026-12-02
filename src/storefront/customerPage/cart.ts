// Pure cart logic for the Customer_Page (REQ-4.4, 4.5, 4.6). The displayed
// total is for display only; the server prices every order.
import type { Product, Storefront } from '../../schema/stack'

export interface CartLine {
  productId: string
  quantity: number
}

export const MAX_LINE_QUANTITY = 99

function clampQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 0
  return Math.min(MAX_LINE_QUANTITY, Math.max(0, Math.trunc(quantity)))
}

/** Adds one unit of a product. An unavailable product leaves the cart unchanged (REQ-4.4). */
export function addToCart(cart: CartLine[], product: Product): CartLine[] {
  if (!product.available) return cart
  const existing = cart.find((l) => l.productId === product.id)
  if (!existing) return [...cart, { productId: product.id, quantity: 1 }]
  return setQuantity(cart, product.id, existing.quantity + 1)
}

/** Sets a line quantity (capped at 99). Zero or less removes the line (REQ-4.6). Unknown ids are not added. */
export function setQuantity(cart: CartLine[], productId: string, quantity: number): CartLine[] {
  const q = clampQuantity(quantity)
  if (q === 0) return cart.filter((l) => l.productId !== productId)
  return cart.map((l) => (l.productId === productId ? { ...l, quantity: q } : l))
}

export function cartItemCount(cart: CartLine[]): number {
  return cart.reduce((sum, l) => sum + l.quantity, 0)
}

/** Display total in minor units (REQ-4.5). Lines whose product is missing or unavailable count as zero. */
export function cartDisplayTotal(cart: CartLine[], storefront: Storefront): number {
  const byId = new Map(storefront.products.map((p) => [p.id, p]))
  return cart.reduce((sum, l) => {
    const p = byId.get(l.productId)
    return p && p.available ? sum + p.priceMinorUnits * l.quantity : sum
  }, 0)
}
