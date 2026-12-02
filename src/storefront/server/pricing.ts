import type { Storefront } from '../../schema/stack'
import type { CartLine, OrderLineResult } from '../api/contract'

export type PriceResult =
  | { lines: OrderLineResult[]; totalMinorUnits: number }
  | { error: 'unknown_product' | 'unavailable_product'; productId: string }

/**
 * Prices an order from the published storefront. Any client price is ignored
 * because CartLine carries only ids and quantities (Requirements 5.1 to 5.3, 5.5, 5.6).
 * Integer Minor_Units only.
 */
export function priceOrder(storefront: Storefront, lines: CartLine[]): PriceResult {
  const byId = new Map(storefront.products.map((p) => [p.id, p]))
  const result: OrderLineResult[] = []
  let total = 0
  for (const line of lines) {
    const product = byId.get(line.productId)
    if (!product) return { error: 'unknown_product', productId: line.productId }
    if (!product.available) return { error: 'unavailable_product', productId: line.productId }
    const lineTotal = product.priceMinorUnits * line.quantity
    total += lineTotal
    result.push({
      productId: product.id,
      name: product.name,
      quantity: line.quantity,
      unitPriceMinorUnits: product.priceMinorUnits,
      lineTotalMinorUnits: lineTotal,
    })
  }
  return { lines: result, totalMinorUnits: total }
}
