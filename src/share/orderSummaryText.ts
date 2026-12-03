// Pure builder for the "Tell the shop on WhatsApp" message (landing-alerts-remix Requirement 12).
// Imports only types from src/schema/ and src/storefront/theme, nothing from src/ui/, src/data/,
// src/ai/ or the Publisher (Requirement 12.16).
import type { Storefront } from '../schema/stack'

export const ORDER_SUMMARY_MAX_CHARS = 1000
export const MIN_SHOP_NUMBER_DIGITS = 5

/** The fields of a placed Order that the message may use. The Order response satisfies this shape. */
export interface OrderSummaryInput {
  customerName: string
  phone?: string
  address?: string
  note?: string
  lines: ReadonlyArray<{ name: string; quantity: number; lineTotalMinorUnits: number }>
  totalMinorUnits: number
  currency: string
}

/** The Storefront fields the message may use. */
export type OrderSummaryStorefront = Pick<Storefront, 'shopName'>

// Caps on free text keep the fixed part of the message well under the limit.
const CAP_SHOP = 80
const CAP_NAME = 80
const CAP_PHONE = 30
const CAP_ADDRESS = 150
const CAP_NOTE = 150
const LINE_NAME_CAPS = [60, 40, 25, 15] as const

function clip(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, Math.max(0, max - 3)).join('')}...`
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function fractionDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

function money(minorUnits: number, currency: string): string {
  const digits = fractionDigits(currency)
  return `${(minorUnits / 10 ** digits).toFixed(digits)} ${currency}`
}

function typed(value: string | undefined, cap: number): string | null {
  if (value === undefined) return null
  const v = oneLine(value)
  return v === '' ? null : clip(v, cap)
}

export function buildOrderSummaryText(order: OrderSummaryInput, storefront: OrderSummaryStorefront): string {
  const shop = clip(oneLine(storefront.shopName), CAP_SHOP)
  const head: string[] = [`New order for ${shop}`, `Name: ${clip(oneLine(order.customerName), CAP_NAME)}`]
  const phone = typed(order.phone, CAP_PHONE)
  const address = typed(order.address, CAP_ADDRESS)
  const note = typed(order.note, CAP_NOTE)
  if (phone) head.push(`Phone: ${phone}`)
  if (address) head.push(`Address: ${address}`)
  if (note) head.push(`Note: ${note}`)
  const tail: string[] = [
    `Total: ${money(order.totalMinorUnits, order.currency)}`,
    `I placed this order on ${shop}'s page.`,
  ]

  const compose = (productLines: string[], omitted: number): string => {
    const items = [...productLines]
    if (omitted > 0) items.push(`+ ${omitted} more ${omitted === 1 ? 'item' : 'items'} not shown`)
    return [...head, '', ...items, '', ...tail].join('\n')
  }
  const lineText = (cap: number): string[] =>
    order.lines.map(
      (l) => `${l.quantity} x ${clip(oneLine(l.name), cap)} - ${money(l.lineTotalMinorUnits, order.currency)}`,
    )

  // 1. Full text, then progressively shorter product names.
  for (const cap of LINE_NAME_CAPS) {
    const text = compose(lineText(cap), 0)
    if (text.length <= ORDER_SUMMARY_MAX_CHARS) return text
  }
  // 2. Drop product lines from the end and state how many were left out.
  const short = lineText(LINE_NAME_CAPS[LINE_NAME_CAPS.length - 1] as number)
  for (let keep = short.length - 1; keep >= 0; keep--) {
    const text = compose(short.slice(0, keep), short.length - keep)
    if (text.length <= ORDER_SUMMARY_MAX_CHARS) return text
  }
  return compose([], short.length).slice(0, ORDER_SUMMARY_MAX_CHARS)
}

/** The Shop_Number reduced to its digits. */
export function shopNumberDigits(shopNumber: string | undefined): string {
  return (shopNumber ?? '').replace(/\D/g, '')
}

/**
 * Builds `https://wa.me/<digits>?text=<encoded>`. Returns null when the number has fewer than 5
 * digits, so the caller hides the link (Requirement 12.10). Makes no network request.
 */
export function buildWhatsAppHandoffUrl(shopNumber: string | undefined, text: string): string | null {
  const digits = shopNumberDigits(shopNumber)
  if (digits.length < MIN_SHOP_NUMBER_DIGITS) return null
  return `https://wa.me/${encodeURIComponent(digits)}?text=${encodeURIComponent(text)}`
}
