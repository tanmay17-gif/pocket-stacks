import { jsPDF } from 'jspdf'
import type { BillData } from './types'
import { drawTextLine, type TextStyle } from './textRender'

const MARGIN = 15
const PAGE_WIDTH = 210
const PAGE_BOTTOM = 280
const RIGHT = PAGE_WIDTH - MARGIN
const COL_DESC_X = MARGIN
const COL_QTY_X = 115
const COL_PRICE_X = 155
const COL_TOTAL_X = RIGHT
const DESC_MAX_CHARS = 48
const LINE_HEIGHT = 6

const NORMAL: TextStyle = { fontSizePt: 10, weight: 'normal' }
const BOLD: TextStyle = { fontSizePt: 10, weight: 'bold' }
const TITLE: TextStyle = { fontSizePt: 18, weight: 'bold' }
const NOTE: TextStyle = { fontSizePt: 9, weight: 'normal', italic: true }

/**
 * Formats an integer minor-unit amount for display only (REQ-3.4).
 * Divides by the currency's minor-unit factor and formats with Intl.NumberFormat.
 */
export function formatMinorUnits(amount: number, currency: string): string {
  let digits = 2
  let formatter: Intl.NumberFormat | null = null
  try {
    formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency })
    digits = formatter.resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    formatter = null
  }
  const factor = 10 ** digits
  const value = amount / factor
  if (formatter) return formatter.format(value)
  return `${currency} ${value.toFixed(digits)}`
}

/** Formats an ISO 8601 date string as DD/MM/YYYY (REQ-3.5). */
function formatBillDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (m) return `${m[3]}/${m[2]}/${m[1]}`
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

/** Splits text into lines of at most maxChars code points, preferring word breaks. */
function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = []
  let current = ''
  for (const word of text.split(/\s+/).filter((w) => w.length > 0)) {
    let w = Array.from(word)
    while (w.length > maxChars) {
      if (current) {
        lines.push(current)
        current = ''
      }
      lines.push(w.slice(0, maxChars).join(''))
      w = w.slice(maxChars)
    }
    const piece = w.join('')
    const candidate = current ? `${current} ${piece}` : piece
    if (Array.from(candidate).length > maxChars) {
      lines.push(current)
      current = piece
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

/**
 * Generates a PDF bill from BillData, entirely on-device.
 * No network calls, no DB calls, no side effects beyond producing the Blob.
 */
export async function generateBill(billData: BillData): Promise<Blob> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const money = (n: number): string => formatMinorUnits(n, billData.currency)
  let y = MARGIN + 5

  const ensureSpace = (needed: number): void => {
    if (y + needed > PAGE_BOTTOM) {
      doc.addPage()
      y = MARGIN + 5
    }
  }

  // Shop name header (REQ-3.8)
  if (billData.shopName) {
    drawTextLine(doc, billData.shopName, MARGIN, y, TITLE)
    y += 10
  }

  // Bill number + date (REQ-3.5, REQ-3.7)
  drawTextLine(doc, `Bill: ${billData.billNumber}`, MARGIN, y, BOLD)
  drawTextLine(doc, `Date: ${formatBillDate(billData.billDate)}`, RIGHT, y, { ...NORMAL, align: 'right' })
  y += LINE_HEIGHT + 1

  // Customer name
  drawTextLine(doc, `Customer: ${billData.customerName}`, MARGIN, y, NORMAL)
  y += LINE_HEIGHT + 4

  // Table header
  drawTextLine(doc, 'Description', COL_DESC_X, y, BOLD)
  drawTextLine(doc, 'Qty', COL_QTY_X, y, { ...BOLD, align: 'right' })
  drawTextLine(doc, 'Unit Price', COL_PRICE_X, y, { ...BOLD, align: 'right' })
  drawTextLine(doc, 'Total', COL_TOTAL_X, y, { ...BOLD, align: 'right' })
  y += 2
  doc.setLineWidth(0.3)
  doc.line(MARGIN, y, RIGHT, y)
  y += LINE_HEIGHT

  // Line items in given order (REQ-3.6)
  for (const item of billData.lineItems) {
    const descLines = wrapText(item.description, DESC_MAX_CHARS)
    ensureSpace(descLines.length * LINE_HEIGHT)
    const firstY = y
    descLines.forEach((line, i) => {
      drawTextLine(doc, line, COL_DESC_X, firstY + i * LINE_HEIGHT, NORMAL)
    })
    drawTextLine(doc, String(item.quantity), COL_QTY_X, firstY, { ...NORMAL, align: 'right' })
    drawTextLine(doc, money(item.unitPrice), COL_PRICE_X, firstY, { ...NORMAL, align: 'right' })
    drawTextLine(doc, money(item.lineTotal), COL_TOTAL_X, firstY, { ...NORMAL, align: 'right' })
    y += descLines.length * LINE_HEIGHT
  }

  y -= LINE_HEIGHT - 2
  doc.line(MARGIN, y, RIGHT, y)
  y += LINE_HEIGHT

  const totalsRow = (label: string, amount: number, style: TextStyle): void => {
    ensureSpace(LINE_HEIGHT)
    drawTextLine(doc, label, COL_PRICE_X, y, { ...style, align: 'right' })
    drawTextLine(doc, money(amount), COL_TOTAL_X, y, { ...style, align: 'right' })
    y += LINE_HEIGHT
  }

  totalsRow('Subtotal', billData.grossTotal, NORMAL)
  if (billData.discount !== 0) totalsRow('Discount', billData.discount, NORMAL)
  if (billData.tax !== 0) totalsRow('Tax', billData.tax, NORMAL)
  totalsRow('Net Total', billData.netTotal, BOLD)
  if (billData.paid !== 0) totalsRow('Paid', billData.paid, NORMAL)
  totalsRow('Balance Due', billData.balanceDue, BOLD)

  // Bill note footer (REQ-3.9)
  if (billData.billNote) {
    y += 6
    for (const line of wrapText(billData.billNote, 90)) {
      ensureSpace(LINE_HEIGHT)
      drawTextLine(doc, line, MARGIN, y, NOTE)
      y += LINE_HEIGHT - 1
    }
  }

  return doc.output('blob')
}
