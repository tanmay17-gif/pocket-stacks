import type { jsPDF } from 'jspdf'

export interface TextStyle {
  fontSizePt: number
  weight: 'normal' | 'bold'
  italic?: boolean
  align?: 'left' | 'right'
}

/** Resolution of canvas-rendered lines, relative to the size placed in the PDF (REQ-4.3). */
export const CANVAS_DPI = 300

const MM_PER_INCH = 25.4
const DEVICE_FONT_STACK = 'system-ui, sans-serif'

/**
 * True if every code point in text is within U+0000–U+00FF, so the built-in
 * Helvetica font can encode it (REQ-4.1).
 */
export function canEncodeWithHelvetica(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    if (cp > 0xff) return false
  }
  return true
}

/**
 * Draws the whole line on an off-screen canvas using the device's fonts, black on
 * transparent. Returns null when no 2D context is available.
 */
export function renderLineToCanvas(
  text: string,
  style: TextStyle,
): { canvas: HTMLCanvasElement; widthMm: number; heightMm: number; ascentMm: number } | null {
  if (typeof document === 'undefined') return null
  let canvas: HTMLCanvasElement
  let ctx: CanvasRenderingContext2D | null
  try {
    canvas = document.createElement('canvas')
    ctx = canvas.getContext('2d')
  } catch {
    return null
  }
  if (!ctx) return null

  const sizePx = (style.fontSizePt * CANVAS_DPI) / 72
  const font = `${style.italic ? 'italic ' : ''}${style.weight} ${sizePx}px ${DEVICE_FONT_STACK}`
  ctx.font = font
  const metrics = ctx.measureText(text)
  const ascentPx =
    Number.isFinite(metrics.fontBoundingBoxAscent) && metrics.fontBoundingBoxAscent > 0
      ? metrics.fontBoundingBoxAscent
      : 0.8 * sizePx
  const descentPx =
    Number.isFinite(metrics.fontBoundingBoxDescent) && metrics.fontBoundingBoxDescent > 0
      ? metrics.fontBoundingBoxDescent
      : 0.25 * sizePx

  const widthPx = Math.max(1, Math.ceil(metrics.width))
  const heightPx = Math.max(1, Math.ceil(ascentPx + descentPx))
  canvas.width = widthPx
  canvas.height = heightPx

  // Resizing a canvas resets its state, so set the font again.
  ctx.font = font
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#000000'
  ctx.fillText(text, 0, ascentPx)

  const pxPerMm = CANVAS_DPI / MM_PER_INCH
  return {
    canvas,
    widthMm: widthPx / pxPerMm,
    heightMm: heightPx / pxPerMm,
    ascentMm: ascentPx / pxPerMm,
  }
}

function setHelvetica(doc: jsPDF, style: TextStyle): void {
  const fontStyle =
    style.weight === 'bold' ? (style.italic ? 'bolditalic' : 'bold') : style.italic ? 'italic' : 'normal'
  doc.setFont('helvetica', fontStyle)
  doc.setFontSize(style.fontSizePt)
}

/**
 * Draws one Text_Line at (x, y), where y is the text baseline in mm.
 */
export function drawTextLine(doc: jsPDF, text: string, x: number, y: number, style: TextStyle): void {
  const align = style.align ?? 'left'

  if (canEncodeWithHelvetica(text)) {
    setHelvetica(doc, style)
    doc.text(text, x, y, { align })
    return
  }

  const rendered = renderLineToCanvas(text, style)
  if (rendered) {
    try {
      const imgX = align === 'right' ? x - rendered.widthMm : x
      const imgY = y - rendered.ascentMm
      doc.addImage(
        rendered.canvas.toDataURL('image/png'),
        'PNG',
        imgX,
        imgY,
        rendered.widthMm,
        rendered.heightMm,
      )
      return
    } catch {
      // fall through to the Helvetica fallback
    }
  }

  let replaced = ''
  for (const ch of text) {
    replaced += (ch.codePointAt(0) ?? 0) > 0xff ? '?' : ch
  }
  console.warn('bills: canvas unavailable, replaced characters Helvetica cannot encode with "?"')
  setHelvetica(doc, style)
  doc.text(replaced, x, y, { align })
}
