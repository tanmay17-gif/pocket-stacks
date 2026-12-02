# Implementation Plan: bills

## Overview

Implement the bills module end-to-end: types and arithmetic, bill number management, text rendering helpers (built-in Helvetica with a canvas fallback for Indian scripts and the ₹ sign), PDF generation, bill storage, sharing and reminders, `makePdf` action wiring, and property tests. All files compile under TypeScript `strict: true`. No `eval`, `new Function`, `innerHTML` with bill content, or `dangerouslySetInnerHTML` anywhere in the module. Each task builds on the previous, ending with the action wiring and property tests connecting everything.

## Tasks

- [x] 1. Implement bill types and arithmetic
  - Define `LineItem` interface and `LineItemSchema` with `z.number().int().positive()` on `quantity` and `z.number().int().min(0)` on `unitPrice` and `lineTotal` per DS-TYPES.
  - Define `BillData` interface and `BillDataSchema` with `z.number().int()` on every monetary field, `z.array(LineItemSchema).min(1)`, and optional string fields per DS-TYPES.
  - Export all inferred TypeScript types: `LineItem`, `BillData`.
  - Implement `computeLineTotal`, `computeGrossTotal`, `computeNetTotal` (floors at zero per REQ-1.10), and `computeBalanceDue` as pure functions with no floats and no `Math.round` per DS-ARITH.
  - These four functions are the **only** place bill totals are computed; no other module recomputes independently.
  - _Requirements: 1.1, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 9.1, 10.1, 10.3, 10.5_

- [x] 2. Implement bill number management
  - Implement `getOrCreateBillPrefix(db)` — reads settings key `"billPrefix"`; if absent generates 4 uppercase alphanumeric chars via `crypto.getRandomValues` with the `[A-Z0-9]` alphabet, stores it, and returns it; subsequent calls return the stored value per DS-NUMBER.
  - Implement `getNextBillNumber(db)` — reads `"billCounter"` (defaults to `1`), assembles `` `${prefix}-${String(counter).padStart(4, '0')}` ``, does **not** increment the counter per DS-NUMBER.
  - Implement `incrementBillCounter(counter, db)` — writes `counter + 1` to settings key `"billCounter"`; must only be called after `insertBill` succeeds per DS-NUMBER.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 10.3_

- [x] 3. Implement text rendering helpers
  - Implement `canEncodeWithHelvetica(text)` in `src/bills/textRender.ts`: returns `true` when every code point is within U+0000–U+00FF per DS-TEXT.
  - Implement `renderLineToCanvas(text, style)`: draw the whole line on an off-screen canvas with the device fonts (`system-ui, sans-serif`), black on transparent, sized at `CANVAS_DPI = 300` relative to the placed size; return the canvas with `widthMm`, `heightMm`, and `ascentMm`, or `null` when no 2D context is available per DS-TEXT.
  - Implement `drawTextLine(doc, text, x, y, style)`: use `doc.setFont('helvetica', ...)` and `doc.text` for encodable lines; otherwise `doc.addImage` of the canvas PNG with the same baseline and alignment; when the canvas is unavailable, replace each character above U+00FF with `?`, draw with Helvetica, and `console.warn` without throwing per DS-TEXT.
  - Do not bundle, embed, or download any font file; no `CREDITS.md` change is needed.
  - Pass the canvas data URL only to `doc.addImage`; no `innerHTML`, `eval`, or `new Function`.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 10.1, 10.3, 10.4_

- [x] 4. Implement PDF generator
  - [x] 4.1 Implement `generateBill(billData: BillData): Promise<Blob>` with `new jsPDF({ unit: 'mm', format: 'a4' })` and return `jsPDF.output('blob')`; draw every text line through `drawTextLine` from Task 3 (Helvetica for Latin-1, canvas image otherwise) and never call `doc.text` directly per DS-PDF and DS-TEXT.
    - No network calls, no DB calls, no side effects beyond producing the Blob.
    - Layout order: shop name header (omit when absent), bill number + date, customer name, line items table, subtotal row, discount row (omit when `0`), tax row (omit when `0`), net total (bold), paid row (omit when `0`), balance due (bold), bill note footer (omit when absent) per DS-PDF.
    - Format `billDate` as `DD/MM/YYYY`; display bill number in header per DS-PDF.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.1, 4.2, 10.1, 10.3, 10.4, 10.5_
  - [x] 4.2 Implement `formatMinorUnits(amount, currency)` per DS-PDF for display formatting.
    - Divide by the currency's minor-unit factor and format with `Intl.NumberFormat`; used only for display — BillData values remain integers.
    - INR output contains the ₹ sign, so those lines take the canvas path in `drawTextLine` automatically.
    - _Requirements: 3.4, 10.3_

- [x] 5. Implement bill storage
  - Implement `storeBill(billData, stackId, db): Promise<string>` — call `BillDataSchema.parse(billData)` first, re-throw `ZodError` without touching DB on failure per DS-STORE.
  - Call `insertBill({ stackId, data: billData as Record<string, unknown>, createdAt: new Date().toISOString() }, db)` and return the generated row id.
  - Re-throw any Dexie IndexedDB write failure; store values as plain primitives through Dexie — no `eval`, no `innerHTML` per DS-STORE.
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 10.1, 10.3, 10.5_

- [x] 6. Implement bill sharing and reminder
  - [x] 6.1 Implement `shareBill(blob, billData, settings)` per DS-SHARE: filename `` `bill-${billData.billNumber}.pdf` ``; try `navigator.share`; fall back to programmatic `<a download>` on `NotAllowedError`, `NotSupportedError`, or when `navigator.share` is `undefined`; compose wa.me summary with shop name, bill number, net total, and balance due; call `openWaMe` — never auto-send.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 10.1, 10.3, 10.4_
  - [x] 6.2 Implement `canSendReminder(billData): boolean` (returns `true` iff `balanceDue > 0`) and `sendReminder(billData, settings)` per DS-REMIND: compose reminder message, call `openWaMe`; defensive no-op when `balanceDue <= 0`; never auto-send.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 10.1, 10.3, 10.4_

- [x] 7. Wire makePdf action in actions.ts
  - Replace the existing `'makePdf'` `console.warn` stub with a real `case 'makePdf':` block per DS-ACT.
  - Guard on `action.template !== 'default'`: log a warning and `break` without calling any pipeline function.
  - Implement the pipeline in order: `getNextBillNumber` → `assembleBillData` (private helper using arithmetic.ts functions) → `generateBill` → `storeBill` → `incrementBillCounter` → `shareBill`.
  - Call `incrementBillCounter` only after `storeBill` resolves — if `storeBill` throws, `incrementBillCounter` must NOT be called.
  - Wrap the entire pipeline in `try/catch`; pass error message to `ctx.onError`; do not re-throw.
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 2.6, 2.7, 10.1, 10.2, 10.3_

- [x] 8. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Write property tests
  - [x]* 9.1 Write property test for net total arithmetic
    - **Property 1: Net total equals sum of line items minus discount plus tax**
    - **Validates: Requirements 1.6, 1.7, 1.8, 1.10, 9.1, 9.3, 9.4**
    - Generate arrays of line items (integer `quantity`, integer `unitPrice`), integer `discount` and `tax`; compute via `computeLineTotal`/`computeGrossTotal`/`computeNetTotal`; assert result equals `Math.max(0, gross - discount + tax)` and `Number.isInteger(net) === true`; `numRuns: 100`.
    - Annotate: `// Feature: bills, Property 1: Net total equals sum of line items minus discount plus tax`
  - [x]* 9.2 Write property test for balance due arithmetic
    - **Property 2: Balance due equals net total minus paid**
    - **Validates: Requirements 1.9, 9.2, 9.3, 9.4**
    - Generate integer `netTotal` and `paid`; assert `computeBalanceDue(netTotal, paid) === netTotal - paid` and `Number.isInteger(balance) === true`; `numRuns: 100`.
    - Annotate: `// Feature: bills, Property 2: Balance due equals net total minus paid`

- [x] 10. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references design section IDs for traceability.
- `assembleBillData` in Task 7 must call all four arithmetic functions from `arithmetic.ts` and must not recompute totals independently (REQ-9.1).
- `incrementBillCounter` is never called when any preceding pipeline step throws (REQ-2.7).
- No `eval`, `new Function`, `innerHTML` with bill content, or `dangerouslySetInnerHTML` anywhere in the bills module (REQ-10.1).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "3"] },
    { "id": 1, "tasks": ["2", "4.1", "4.2"] },
    { "id": 2, "tasks": ["5", "6.1", "6.2"] },
    { "id": 3, "tasks": ["7"] },
    { "id": 4, "tasks": ["8"] },
    { "id": 5, "tasks": ["9.1", "9.2"] },
    { "id": 6, "tasks": ["10"] }
  ]
}
```
