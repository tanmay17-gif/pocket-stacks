# Design: bills

## Overview

The bills feature wires the existing `makePdf` ButtonAction stub to a complete offline bill pipeline. When an owner taps a "Make PDF" button on a card, the app assembles a `BillData` object from the current record and stack settings, assigns a unique bill number, renders a PDF using jsPDF entirely on-device, stores the bill in the local `bills` table, increments the bill counter, and opens a share sheet and a `wa.me` link — all without any network call.

The feature is structured around five concerns, each in a dedicated module under `src/bills/`:

1. **Types and schemas** (`types.ts`) — `BillData`, `LineItem`, `BillDataSchema`. All monetary fields are integers in minor units; Zod enforces this at every boundary.
2. **Arithmetic** (`arithmetic.ts`) — four pure functions that compute line totals, gross total, net total, and balance due. No floats, no side effects.
3. **Bill number** (`billNumber.ts`) — prefix generation and sequential counter management backed by the `settings` repository.
4. **PDF generation** (`pdfGenerator.ts`, `textRender.ts`) — jsPDF renderer that draws Latin-1 text with the built-in Helvetica font and renders any other line (Hindi, Tamil, the ₹ sign) to a high-resolution canvas with the device's fonts, placed in the PDF as an image.
5. **Storage, sharing, and reminders** (`billStore.ts`, `billShare.ts`, `reminder.ts`) — Zod-validated write to the `bills` table; Web Share API / `<a download>` fallback; `wa.me` links the owner sends manually.

A thin modification to `src/engine/actions.ts` wires the `makePdf` case to the pipeline. All files compile under TypeScript `strict: true`. No `eval`, `new Function`, `innerHTML` with bill content, or `dangerouslySetInnerHTML` anywhere in this spec (REQ-10.1).

---

## Architecture

```mermaid
flowchart TD
    A[ButtonC.tsx\nonClick] -->|runActions| B[actions.ts\ncase 'makePdf']
    B -->|1 getNextBillNumber| C[billNumber.ts]
    B -->|2 assemble + computeArithmetic| D[arithmetic.ts]
    B -->|3 generateBill| E[pdfGenerator.ts]
    E -->|every text line| F[textRender.ts\ndrawTextLine]
    F -->|characters above U+00FF| G[canvas image via addImage]
    B -->|4 storeBill| H[billStore.ts]
    H -->|BillDataSchema.parse| I[types.ts]
    H -->|insertBill| J[(Dexie\nbills table)]
    B -->|5 incrementBillCounter| C
    B -->|6 shareBill| K[billShare.ts]
    K -->|navigator.share or download| L[OS share sheet / browser]
    K -->|openWaMe| M[WhatsApp\nowner taps Send]
    N[BillListCard.tsx] -->|canSendReminder| O[reminder.ts]
    O -->|openWaMe| M
```

The arithmetic module is the single source of truth for all bill totals. Neither the PDF renderer nor the storage module recomputes totals independently (REQ-9.1). The `makePdf` action never throws to its caller; all errors are surfaced via `ctx.onError` (REQ-8.5).

---

## Components and Interfaces

### DS-TYPES — Bill types and schemas (`src/bills/types.ts`)

**Integer minor-unit invariant**: Every monetary value in `BillData` is stored and computed as an integer number of minor units (paise for INR, cents for USD, etc.). TypeScript's `number` type cannot distinguish floats from integers at compile time, so the Zod schema uses `z.number().int()` on every money field to enforce the invariant at every boundary — on input assembly, before DB writes, and on backup restore. No `Math.round`, `parseFloat`, or floating-point arithmetic is ever applied to monetary values (REQ-1.5, REQ-10.5).

```ts
// src/bills/types.ts

import { z } from 'zod'

export interface LineItem {
  description: string
  quantity:    number   // positive integer
  unitPrice:   number   // integer minor units
  lineTotal:   number   // quantity * unitPrice — integer minor units
}

export const LineItemSchema = z.object({
  description: z.string().min(1).max(500),
  quantity:    z.number().int().positive(),
  unitPrice:   z.number().int().min(0),
  lineTotal:   z.number().int().min(0),
})

export interface BillData {
  billNumber:   string
  billDate:     string        // ISO 8601 date string, displayed as DD/MM/YYYY in PDF
  shopName?:    string        // from settings.shopName — absent if not set
  customerName: string        // from linked record
  recordId:     string        // originating RecordRow id
  lineItems:    LineItem[]    // at least one item
  discount:     number        // integer minor units; 0 if none
  tax:          number        // integer minor units; 0 if none
  grossTotal:   number        // integer minor units; sum of all lineItem.lineTotal
  netTotal:     number        // integer minor units; grossTotal - discount + tax (≥ 0)
  paid:         number        // integer minor units; 0 if none
  balanceDue:   number        // integer minor units; netTotal - paid
  billNote?:    string        // from settings.billNote — absent if not set
  currency:     string        // ISO 4217 code, e.g. "INR"
}

export const BillDataSchema: z.ZodType<BillData> = z.object({
  billNumber:   z.string().min(1).max(20),
  billDate:     z.string().min(1),
  shopName:     z.string().max(200).optional(),
  customerName: z.string().min(1).max(200),
  recordId:     z.string().min(1),
  lineItems:    z.array(LineItemSchema).min(1),
  discount:     z.number().int().min(0),
  tax:          z.number().int().min(0),
  grossTotal:   z.number().int().min(0),
  netTotal:     z.number().int().min(0),
  paid:         z.number().int().min(0),
  balanceDue:   z.number().int(),       // may be negative if overpaid
  billNote:     z.string().max(500).optional(),
  currency:     z.string().length(3),
})
```

No floats are permitted on `discount`, `tax`, `grossTotal`, `netTotal`, `paid`, or `balanceDue`. Because TypeScript cannot prevent a caller from passing `1.5` where `number` is declared, `BillDataSchema` with `z.number().int()` is the enforcing safety net at every boundary (REQ-1.5, REQ-10.5).

---

### DS-ARITH — Bill arithmetic (`src/bills/arithmetic.ts`)

Pure functions with no side effects and no DB calls. These are the **only** place bill totals are computed; the PDF renderer and storage both call these functions and must not recompute independently (REQ-1.6, REQ-1.7, REQ-1.8, REQ-1.9, REQ-9.1).

No `Math.round`, `parseFloat`, or floating-point arithmetic on any monetary value. All inputs and outputs are integers.

```ts
// src/bills/arithmetic.ts

import type { LineItem } from './types'

/**
 * Computes a single line item total.
 * Both arguments must be non-negative integers; result is an integer.
 * REQ-1.7
 */
export function computeLineTotal(quantity: number, unitPrice: number): number

/**
 * Sums all lineItem.lineTotal values.
 * Result is an integer (sum of integers).
 * REQ-1.6
 */
export function computeGrossTotal(lineItems: LineItem[]): number

/**
 * Computes net total = grossTotal - discount + tax.
 * Returns 0 if the arithmetic result is negative (REQ-1.10).
 * All arguments are integers; result is an integer ≥ 0.
 * REQ-1.8, REQ-1.10
 */
export function computeNetTotal(
  grossTotal: number,
  discount:   number,
  tax:        number,
): number

/**
 * Computes balance due = netTotal - paid.
 * Both arguments are integers; result is an integer (may be negative if overpaid).
 * REQ-1.9
 */
export function computeBalanceDue(netTotal: number, paid: number): number
```

---

### DS-NUMBER — Bill number (`src/bills/billNumber.ts`)

The bill number has two parts: a 4-character device prefix (`[A-Z0-9]`) generated once per device and stored in settings, and a sequential counter stored separately and incremented only after successful bill storage (REQ-2.7).

```ts
// src/bills/billNumber.ts

import type { PocketStacksDB } from '../data/db'

/**
 * Reads settings key "billPrefix". If absent, generates 4 uppercase alphanumeric
 * characters using crypto.getRandomValues with the [A-Z0-9] alphabet, stores it,
 * and returns it. Subsequent calls always return the stored value (REQ-2.1, REQ-2.2).
 */
export async function getOrCreateBillPrefix(db: PocketStacksDB): Promise<string>

/**
 * Reads settings key "billCounter" (defaults to 1 if absent).
 * Assembles the bill number as `{prefix}-${String(counter).padStart(4, '0')}`.
 * Does NOT increment the counter — that happens only after storeBill succeeds (REQ-2.3, REQ-2.4, REQ-2.6, REQ-2.7).
 */
export async function getNextBillNumber(
  db: PocketStacksDB,
): Promise<{ billNumber: string; counter: number }>

/**
 * Writes counter + 1 to settings key "billCounter".
 * Called only after insertBill succeeds (REQ-2.5, REQ-2.7).
 */
export async function incrementBillCounter(
  counter: number,
  db:      PocketStacksDB,
): Promise<void>
```

**Bill number format**: `{PREFIX}-{NNNN}` — e.g. `AB12-0001`. The prefix is exactly 4 characters from `[A-Z0-9]`. The counter is zero-padded to 4 digits (REQ-2.4).

---

### DS-PDF — PDF generation (`src/bills/pdfGenerator.ts`)

`generateBill` is the only public function. It runs entirely on-device with no network calls (REQ-3.1, REQ-3.2, REQ-10.4). Security: no `eval`, no `new Function`, no `innerHTML` with bill content, no `dangerouslySetInnerHTML`. `BillData` values are plain numbers and strings passed directly to jsPDF text methods — never interpolated into HTML or executed as code (REQ-10.1).

```ts
// src/bills/pdfGenerator.ts

import type { BillData } from './types'

/**
 * Generates a PDF bill from BillData.
 * Returns a Blob of type 'application/pdf'.
 * No network calls, no DB calls, no side effects beyond producing the Blob.
 * REQ-3.1, REQ-3.2, REQ-10.4
 */
export async function generateBill(billData: BillData): Promise<Blob>

/**
 * Formats an integer minor-unit amount for display in the PDF.
 * Divides by the currency's minor-unit factor (100 for INR/USD, 1 for JPY),
 * formats with Intl.NumberFormat using the currency code.
 * Used ONLY for display text; the BillData values remain integers throughout (REQ-3.4).
 */
export function formatMinorUnits(amount: number, currency: string): string
```

**jsPDF configuration**:
- `new jsPDF({ unit: 'mm', format: 'a4' })`
- All text is drawn through `drawTextLine` from `DS-TEXT`; `generateBill` never calls `doc.text` directly.
- Returns `jsPDF.output('blob')`.

**PDF layout order** (REQ-3.3):

| Section | Condition | Style |
|---|---|---|
| Shop name header | Present only if `billData.shopName` is set (REQ-3.8) | Bold, top of page |
| Bill number + date | Always | Normal |
| Customer name | Always | Normal |
| Line items table (Description \| Qty \| Unit Price \| Total) | Always | Header row bold |
| Subtotal row (= grossTotal) | Always | Normal |
| Discount row | Only if `discount !== 0` | Normal |
| Tax row | Only if `tax !== 0` | Normal |
| Net total row | Always | Bold |
| Paid row | Only if `paid !== 0` | Normal |
| Balance due row | Always | Bold |
| Bill note footer | Present only if `billData.billNote` is set (REQ-3.9) | Italic |

**Date formatting**: The `billDate` ISO string is displayed as `DD/MM/YYYY` in the PDF (REQ-3.5). Line items are rendered in the order they appear in `billData.lineItems` (REQ-3.6). The bill number appears in the header area (REQ-3.7).

**Currency formatting**: `formatMinorUnits` divides by the minor-unit factor (e.g. `100` for INR/USD, `1` for JPY) and formats with `Intl.NumberFormat({ style: 'currency', currency })`. This is display-only; `BillData` retains integer values throughout (REQ-3.4).

---

### DS-TEXT — Text rendering: Helvetica with canvas fallback (`src/bills/textRender.ts`)

No font file is bundled, embedded, or downloaded (REQ-4.5). Text that Helvetica can encode is drawn with jsPDF's built-in Helvetica. Any other line is drawn to a canvas with the device's fonts and placed in the PDF as an image. The unit of decision is the whole Text_Line (one header, table cell, or totals label or value), so a line never mixes Helvetica text and image fragments with different baselines.

```ts
// src/bills/textRender.ts

export interface TextStyle {
  fontSizePt: number
  weight:     'normal' | 'bold'
  italic?:    boolean
  align?:     'left' | 'right'
}

/** Resolution of canvas-rendered lines, relative to the size placed in the PDF (REQ-4.3). */
export const CANVAS_DPI = 300

/**
 * True if every code point in text is within U+0000–U+00FF, so the built-in
 * Helvetica font can encode it (REQ-4.1).
 */
export function canEncodeWithHelvetica(text: string): boolean

/**
 * Draws the whole line on an off-screen canvas using the device's fonts
 * (font-family: system-ui, sans-serif). Black text on a transparent background.
 * Canvas pixel size = placed size in mm × CANVAS_DPI / 25.4 (REQ-4.2, REQ-4.3).
 * Returns null when no 2D context is available.
 */
export function renderLineToCanvas(
  text:  string,
  style: TextStyle,
): { canvas: HTMLCanvasElement; widthMm: number; heightMm: number; ascentMm: number } | null

/**
 * Draws one Text_Line at (x, y), where y is the text baseline in mm.
 * - Encodable: doc.setFont('helvetica', ...), doc.setFontSize, doc.text with the given align (REQ-4.1).
 * - Otherwise: renderLineToCanvas, then doc.addImage(canvas.toDataURL('image/png'), 'PNG', ...)
 *   positioned so the image baseline equals y and the image honours style.align (REQ-4.2, REQ-4.4).
 * - Canvas unavailable: replace each character above U+00FF with '?', draw with Helvetica,
 *   console.warn, never throw (REQ-4.6).
 */
export function drawTextLine(
  doc:   import('jspdf').jsPDF,
  text:  string,
  x:     number,
  y:     number,
  style: TextStyle,
): void
```

**Canvas sizing**: font size in canvas pixels is `fontSizePt × CANVAS_DPI / 72`. Width comes from `ctx.measureText`; ascent and descent come from the font bounding box metrics (falling back to `0.8 × size` and `0.25 × size` when unavailable). The mm values returned are the canvas pixel sizes divided by `CANVAS_DPI / 25.4`, so the image is placed at its natural size with no scaling blur.

**Device fonts**: the canvas font stack is `system-ui, sans-serif`. The browser picks a glyph source per character, so Devanagari, Tamil, and the ₹ sign render with whatever the device provides, with no network request (REQ-10.4).

**Consequences**: because `formatMinorUnits` returns the ₹ sign for INR, every INR amount takes the canvas path. Lines drawn as images are not selectable or searchable in the PDF, and each adds a small PNG (a few KB at 300 DPI) to the file. This is accepted in exchange for shipping no font.

**Security**: the PNG data URL is passed only to `doc.addImage`. Text is drawn with `fillText`, never parsed as HTML. No `innerHTML`, `eval`, or `new Function` (REQ-10.1).

---

### DS-SHARE — Bill sharing (`src/bills/billShare.ts`)

```ts
// src/bills/billShare.ts

import type { BillData } from './types'
import type { Settings } from '../schema/stack'
import { openWaMe } from '../share/stackShare'    // from whatsapp-sharing spec; never auto-sends
import { formatMinorUnits } from './pdfGenerator'

/**
 * Shares the bill PDF and composes a wa.me summary link.
 * NEVER automatically sends any WhatsApp message — owner must tap Send (REQ-5.6, REQ-10.4).
 * No network calls (REQ-10.4).
 *
 * Steps:
 * 1. filename = `bill-${billData.billNumber}.pdf`
 * 2. Try navigator.share({ files: [new File([blob], filename, { type: 'application/pdf' })] })
 * 3. On NotAllowedError, NotSupportedError, or if navigator.share is undefined:
 *    trigger programmatic <a download> click with URL.createObjectURL(blob) (REQ-5.1, REQ-5.2, REQ-5.3)
 * 4. Compose wa.me summary: shop name (if present), bill number, net total, balance due (REQ-5.4)
 * 5. Call openWaMe(encodeURIComponent(summary), settings.whatsapp) — if whatsapp absent,
 *    openWaMe opens without a recipient (REQ-5.5, REQ-5.7)
 *
 * REQ-5.1–5.7
 */
export async function shareBill(
  blob:     Blob,
  billData: BillData,
  settings: Settings,
): Promise<void>
```

**wa.me summary format**:
```
{settings.shopName ?? ''}
Bill: {billData.billNumber}
Total: {formatMinorUnits(billData.netTotal, billData.currency)}
Balance due: {formatMinorUnits(billData.balanceDue, billData.currency)}
```

`openWaMe` is imported from `src/share/stackShare.ts` (whatsapp-sharing spec). It opens a `wa.me` link in a new tab; the owner must tap Send — no automatic sending (REQ-5.6).

---

### DS-REMIND — Send reminder (`src/bills/reminder.ts`)

```ts
// src/bills/reminder.ts

import type { BillData } from './types'
import type { Settings } from '../schema/stack'
import { openWaMe } from '../share/stackShare'    // never auto-sends
import { formatMinorUnits } from './pdfGenerator'

/**
 * Returns true when a reminder is appropriate — i.e. when balanceDue > 0.
 * Returns false for zero or negative balance (overpaid).
 * UI must NOT offer "Send reminder" when this returns false (REQ-6.5).
 */
export function canSendReminder(billData: BillData): boolean

/**
 * Composes the reminder message and opens a wa.me link.
 * NEVER automatically sends the message — owner must tap Send in WhatsApp (REQ-6.3).
 * No-op if billData.balanceDue <= 0 (defensive guard, REQ-6.5).
 * WHERE settings.whatsapp is absent, openWaMe opens without a recipient (REQ-6.4).
 *
 * Message format (REQ-6.1):
 * "Hi {customerName}, your balance of {balanceDue} is due on bill {billNumber}."
 */
export function sendReminder(billData: BillData, settings: Settings): void
```

The reminder message is composed as a plain string passed to `openWaMe` via `encodeURIComponent`. No network call is made; the user opens WhatsApp and taps Send themselves (REQ-6.3, REQ-10.4).

---

### DS-STORE — Bill storage (`src/bills/billStore.ts`)

```ts
// src/bills/billStore.ts

import type { BillData } from './types'
import type { PocketStacksDB } from '../data/db'
import { BillDataSchema } from './types'
import { insertBill } from '../data/repositories/billsRepo'

/**
 * Validates and stores a bill in the bills table.
 * Returns the new BillRow id.
 *
 * Steps:
 * 1. BillDataSchema.parse(billData) — throws ZodError if invalid (REQ-7.3, REQ-7.4)
 * 2. insertBill({ stackId, data: billData as Record<string,unknown>, createdAt: new Date().toISOString() }, db)
 * 3. Returns the generated row id
 *
 * On ZodError: re-throws; caller surfaces error to owner; no DB write (REQ-7.3, REQ-7.4).
 * On IndexedDB write failure: re-throws; Dexie does not partially write (REQ-7.5).
 * billData values are plain primitives stored as JSON — no eval, no innerHTML (REQ-10.1).
 * All monetary fields are integers (enforced by BillDataSchema before the write, REQ-7.6).
 */
export async function storeBill(
  billData: BillData,
  stackId:  string,
  db:       PocketStacksDB,
): Promise<string>
```

The `BillDataSchema.parse` call is the last gate before any DB write. If any monetary field is a float, the schema throws before `insertBill` is called (REQ-7.3, REQ-7.4). Security: `billData` values are plain primitives; they are stored as JSON through Dexie — no `eval`, no `innerHTML` (REQ-10.1).

---

### DS-ACT — `makePdf` action wiring (`src/engine/actions.ts` modification)

The existing `console.warn` stub for `'makePdf'` is replaced with a real dispatch. `DataActionContext` from `local-data` already supplies `db` and `stackId`; no new context fields are needed.

```ts
// src/engine/actions.ts — case 'makePdf' replacement

case 'makePdf': {
  if (action.template !== 'default') {
    console.warn('Unknown bill template:', action.template)
    break                                        // REQ-8.3
  }
  try {
    // 1. Assign bill number (before PDF generation, REQ-2.6)
    const { billNumber, counter } = await getNextBillNumber(ctx.db)

    // 2. Assemble BillData from ctx.record and ctx.stack.settings
    //    Use computeLineTotal, computeGrossTotal, computeNetTotal, computeBalanceDue
    //    from arithmetic.ts (REQ-9.1 — single source of truth for totals)
    const billData = assembleBillData(ctx.record, ctx.stack.settings, billNumber)

    // 3. Generate PDF on-device (REQ-3.1, REQ-3.2, REQ-10.4)
    const blob = await generateBill(billData)

    // 4. Store bill; throws on ZodError or IndexedDB failure (REQ-7.3–7.5)
    await storeBill(billData, ctx.stackId, ctx.db)

    // 5. Increment counter only after successful storage (REQ-2.5, REQ-2.7)
    await incrementBillCounter(counter, ctx.db)

    // 6. Share PDF and compose wa.me link (REQ-5.1–5.7); never auto-sends
    await shareBill(blob, billData, ctx.stack.settings ?? {})

  } catch (err) {
    // Surface plain-English error message; do not rethrow (REQ-8.5)
    ctx.onError(err instanceof Error ? err.message : 'Bill generation failed.')
  }
  break
}
```

**Pipeline order**: `getNextBillNumber` → `assembleBillData` → `generateBill` → `storeBill` → `incrementBillCounter` → `shareBill` (REQ-2.6, REQ-2.7, REQ-8.1, REQ-8.4).

`assembleBillData` is a private helper in `actions.ts` that extracts customer name, line items, discount, tax, and paid amount from `ctx.record`, reads `settings.currency` (defaulting to `'INR'`), calls the four arithmetic functions, and assembles the `BillData` object (REQ-8.1, REQ-8.2). It validates all inputs with Zod before use (REQ-10.2).

---

## Data Models

### BillData fields summary

| Field | Type | Source | Integer? |
|---|---|---|---|
| `billNumber` | `string` | `getNextBillNumber` | — |
| `billDate` | `string` | `new Date().toISOString().slice(0,10)` | — |
| `shopName` | `string?` | `settings.shopName` | — |
| `customerName` | `string` | `ctx.record` | — |
| `recordId` | `string` | `RecordRow.id` | — |
| `lineItems` | `LineItem[]` | `ctx.record` + `computeLineTotal` | each `lineTotal` is integer |
| `discount` | `number` | `ctx.record` (default 0) | ✓ |
| `tax` | `number` | `ctx.record` (default 0) | ✓ |
| `grossTotal` | `number` | `computeGrossTotal` | ✓ |
| `netTotal` | `number` | `computeNetTotal` | ✓ |
| `paid` | `number` | `ctx.record` (default 0) | ✓ |
| `balanceDue` | `number` | `computeBalanceDue` | ✓ |
| `billNote` | `string?` | `settings.billNote` | — |
| `currency` | `string` | `settings.currency` (default `'INR'`) | — |

### Storage in `bills` table

The `BillRow.data` column stores `billData` as a `Record<string, unknown>`. All monetary fields are integers enforced by `BillDataSchema` before the write. The `recordId` field links the bill to its source `RecordRow` (REQ-7.1, REQ-7.2).

### Settings keys used

| Key | Meaning |
|---|---|
| `billPrefix` | 4-char `[A-Z0-9]` prefix, generated once per device |
| `billCounter` | Sequential integer, incremented after each successful bill |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Net total equals sum of line items minus discount plus tax

*For any* array of line items (each with an integer quantity and integer unit price), and any integer discount and tax values, the computed net total SHALL equal `Math.max(0, sum(all lineTotals) - discount + tax)`, and the result SHALL be an integer.

**Validates: Requirements 1.6, 1.7, 1.8, 1.10, 9.1, 9.3, 9.4**

### Property 2: Balance due equals net total minus paid

*For any* integer net total and integer paid amount, the computed balance due SHALL equal `netTotal - paid`, and the result SHALL be an integer.

**Validates: Requirements 1.9, 9.2, 9.3, 9.4**

### Property 3: Bill number always matches the expected format

*For any* integer counter between 1 and 9999, the bill number returned by `getNextBillNumber` SHALL match the pattern `/^[A-Z0-9]{4}-\d{4}$/`.

**Validates: Requirements 2.4**

### Property 4: BillData schema rejects float monetary fields

*For any* BillData object where at least one monetary field (`discount`, `tax`, `grossTotal`, `netTotal`, `paid`, or `balanceDue`) contains a non-integer number, `BillDataSchema.parse` SHALL throw a `ZodError`.

**Validates: Requirements 1.5, 7.3, 10.5**

### Property 5: canSendReminder correctly reflects balance

*For any* BillData object, `canSendReminder` SHALL return `true` if and only if `balanceDue > 0`.

**Validates: Requirements 6.5**

### Property 6: Reminder message contains required fields

*For any* BillData object with `balanceDue > 0`, the reminder message composed by `sendReminder` SHALL contain the customer name, the formatted balance due, and the bill number.

**Validates: Requirements 6.1**

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| `assembleBillData` — record missing expected field | Defaults to empty string or 0; `BillDataSchema.parse` in `storeBill` will catch invalid results before the DB write (REQ-7.4). |
| `BillDataSchema.parse` fails (e.g. float in money field) | Re-throws `ZodError`; caught by `actions.ts` try/catch; `ctx.onError` surfaces message; no DB write (REQ-7.4, REQ-8.5). |
| `insertBill` IndexedDB write fails | Re-throws Dexie error; caught by `actions.ts`; `ctx.onError` surfaces message; `incrementBillCounter` is NOT called (REQ-7.5, REQ-2.7). |
| `generateBill` jsPDF error | Re-throws; caught by `actions.ts`; `ctx.onError` surfaces message; no bill stored (REQ-8.5). |
| Canvas 2D context unavailable | `renderLineToCanvas` returns `null`; `drawTextLine` replaces each character above U+00FF with `?`, draws with Helvetica, and logs a warning; generation continues (REQ-4.6). |
| `navigator.share` unavailable or throws `NotAllowedError` / `NotSupportedError` | Falls back to programmatic `<a download>` click (REQ-5.2). |
| `action.template !== 'default'` | Logs warning; skips bill generation; no error thrown to caller (REQ-8.3, REQ-8.5). |
| `sendReminder` called with `balanceDue <= 0` | Defensive no-op; no `wa.me` link opened (REQ-6.5). |

All error messages surfaced to the owner via `ctx.onError` are plain English. Stack traces are logged to `console.error` only, never shown in the UI.

---

## Testing Strategy

**Property-based tests** (see DS-TST) verify the arithmetic invariants using `fast-check`. Each test references its design property via a comment tag. Minimum 100 iterations per property test (REQ-9.3).

**Unit tests** cover specific examples and edge cases:

- `computeNetTotal` returns 0 when `grossTotal - discount + tax < 0`.
- `computeBalanceDue` returns a negative number for overpaid scenario (balanceDue < 0).
- `BillDataSchema.parse` rejects an object with `grossTotal: 1.5`.
- `BillDataSchema.parse` accepts a minimal valid `BillData`.
- `getOrCreateBillPrefix` generates a 4-char uppercase alphanumeric string on first call and returns the same value on the second call.
- `getNextBillNumber` with counter 7 returns `${prefix}-0007`.
- `incrementBillCounter` with counter 42 writes `'43'` to settings.
- `formatMinorUnits(10050, 'INR')` returns a string containing `'100.50'` or the locale-formatted equivalent.
- `canEncodeWithHelvetica('hello')` returns `true`.
- `canEncodeWithHelvetica('नमस्ते')` and `canEncodeWithHelvetica('₹100')` return `false`.
- `drawTextLine` with Latin-1 text calls `doc.text` and never calls `doc.addImage`.
- `drawTextLine` with Devanagari text and a mocked canvas calls `doc.addImage` once and `doc.text` never.
- `renderLineToCanvas` returns a canvas whose pixel width is at least `widthMm × 300 / 25.4`.
- `drawTextLine` with no 2D context draws `?` in place of each character above U+00FF, logs a warning, and does not throw.
- `canSendReminder` returns `false` when `balanceDue === 0`.
- `shareBill` falls back to `<a download>` when `navigator.share` is `undefined`.
- `storeBill` calls `insertBill` exactly once on success.
- `storeBill` does not call `insertBill` when `BillDataSchema.parse` throws.

**Integration tests** cover:

- Full `makePdf` pipeline from `ctx.record` through storage and counter increment with a `fake-indexeddb` backed DB.
- `storeBill` → `listBills` round-trip: stored bill is retrievable and `billNumber` matches.
- Reminder flow: `canSendReminder` → `sendReminder` constructs the correct `wa.me` URL.

---

### DS-TST — Property tests (`src/bills/bills.test.ts`)

Uses `fast-check` v4 (already in `devDependencies`).

```ts
// src/bills/bills.test.ts

import fc from 'fast-check'
import { computeLineTotal, computeGrossTotal, computeNetTotal, computeBalanceDue } from './arithmetic'
import { BillDataSchema } from './types'
import { canSendReminder } from './reminder'
import type { LineItem } from './types'

// Feature: bills, Property 1: Net total equals sum of line items minus discount plus tax
fc.assert(
  fc.property(
    fc.record({
      lineItems: fc.array(
        fc.record({
          quantity:  fc.integer({ min: 1,  max: 9_999 }),
          unitPrice: fc.integer({ min: 0, max: 999_999 }),
        }),
        { minLength: 1, maxLength: 20 },
      ),
      discount: fc.integer({ min: 0, max: 99_999 }),
      tax:      fc.integer({ min: 0, max: 99_999 }),
    }),
    ({ lineItems, discount, tax }) => {
      const items: LineItem[] = lineItems.map(i => ({
        description: 'item',
        quantity:    i.quantity,
        unitPrice:   i.unitPrice,
        lineTotal:   computeLineTotal(i.quantity, i.unitPrice),
      }))
      const gross = computeGrossTotal(items)
      const net   = computeNetTotal(gross, discount, tax)

      expect(net).toBe(Math.max(0, gross - discount + tax))
      expect(Number.isInteger(net)).toBe(true)       // REQ-9.4
    },
  ),
  { numRuns: 100 },   // REQ-9.3
)

// Feature: bills, Property 2: Balance due equals netTotal minus paid
fc.assert(
  fc.property(
    fc.record({
      netTotal: fc.integer({ min: 0,         max: 9_999_999 }),
      paid:     fc.integer({ min: 0,         max: 9_999_999 }),
    }),
    ({ netTotal, paid }) => {
      const balance = computeBalanceDue(netTotal, paid)
      expect(balance).toBe(netTotal - paid)
      expect(Number.isInteger(balance)).toBe(true)   // REQ-9.4
    },
  ),
  { numRuns: 100 },   // REQ-9.3
)
```

Each test is configured with `numRuns: 100` as required by REQ-9.3.

---

## File Map

```
src/
  bills/
    types.ts              ← BillData, LineItem, BillDataSchema, LineItemSchema
    arithmetic.ts         ← computeLineTotal, computeGrossTotal, computeNetTotal, computeBalanceDue
    billNumber.ts         ← getOrCreateBillPrefix, getNextBillNumber, incrementBillCounter
    pdfGenerator.ts       ← generateBill, formatMinorUnits
    textRender.ts         ← canEncodeWithHelvetica, renderLineToCanvas, drawTextLine
    billStore.ts          ← storeBill
    billShare.ts          ← shareBill
    reminder.ts           ← canSendReminder, sendReminder
    bills.test.ts         ← property tests (fast-check) + unit tests (Vitest)
  engine/
    actions.ts            ← makePdf case replacement (existing file, modified)
  ui/
    BillListCard.tsx      ← lists stored bills for a stack; "Send reminder" button per bill
                            (shown only when canSendReminder returns true)
```
