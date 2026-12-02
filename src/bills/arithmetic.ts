import type { LineItem } from './types'

// Single source of truth for bill totals. Integer minor units only; no rounding.

/** quantity * unitPrice (REQ-1.7). */
export function computeLineTotal(quantity: number, unitPrice: number): number {
  return quantity * unitPrice
}

/** Sum of all lineTotal values (REQ-1.6). */
export function computeGrossTotal(lineItems: LineItem[]): number {
  let sum = 0
  for (const item of lineItems) sum += item.lineTotal
  return sum
}

/** grossTotal - discount + tax, floored at 0 (REQ-1.8, REQ-1.10). */
export function computeNetTotal(grossTotal: number, discount: number, tax: number): number {
  const net = grossTotal - discount + tax
  return net < 0 ? 0 : net
}

/** netTotal - paid; negative when overpaid (REQ-1.9). */
export function computeBalanceDue(netTotal: number, paid: number): number {
  return netTotal - paid
}
