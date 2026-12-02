# Implementation Plan: whatsapp-sharing

## Overview

Implement the whatsapp-sharing feature end-to-end: a pure codec, stack-sharing utilities, preview and viewer UI components, share-link detection, order form utilities, order import logic, and property-based tests. All files live under `src/share/` and `src/ui/`. Each task builds on the previous, ending with the property tests wiring everything together.

## Tasks

- [x] 1. Implement the deflate-raw codec
  - Create `src/share/codec.ts` with `encode` and `decode` per DS-CODEC.
  - `encode`: UTF-8 encode, pipe through `CompressionStream("deflate-raw")`, collect chunks, convert via `btoa`, apply base64url substitutions (`+`→`-`, `/`→`_`, strip `=`), return `{ ok: false, overflow: true }` when result exceeds 4000 chars, else `{ ok: true, value }`.
  - `decode`: validate every character matches `/^[A-Za-z0-9\-_]+$/` and return `{ ok: false, error }` immediately on mismatch; restore base64 padding; pipe through `DecompressionStream("deflate-raw")`; wrap decompression in try/catch; decode with `TextDecoder`.
  - Export `EncodeResult` and `DecodeResult` discriminated union types.
  - No `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML`. No DB calls, no side effects.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 12.2, 14.1_

- [x] 2. Implement stack-sharing utilities
  - Create `src/share/stackShare.ts` with `buildShareUrl`, `shareStack`, and `openWaMe` per DS-SHARE.
  - `buildShareUrl`: assemble structure-only payload (no record rows), call `codec.encode`; on overflow create a `Blob` with filename `pocket-stacks-{name}-YYYY-MM-DD.txt`; return `{ kind: "url" }` or `{ kind: "overflow", blob, filename }`.
  - `shareStack`: show phone-number warning before generating any `wa.me` link; attempt `navigator.share`; fall back to `openWaMe` on `NotAllowedError`, `AbortError`, or missing API; on overflow programmatically click a temporary `<a download>` and revoke the object URL.
  - `openWaMe`: build `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(contentUrl)}` and call `window.open(url, "_blank")`; never sends automatically.
  - No `eval`, `new Function`, `innerHTML` with stack content, or `dangerouslySetInnerHTML`.
  - _Requirements: 2.1, 2.2, 2.3, 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.2, 14.1, 14.4, 14.5_

- [x] 3. Implement share preview card UI
  - Create `src/ui/SharePreviewCard.tsx` with the `SharePreviewCard` component per DS-SHARE.
  - Render `.retro-card` outer container with stack name in `font-pixel`, card count paragraph, and `<ul>` of all collection names at ≥ 16 px.
  - "Add to my apps" button: `.retro-btn`, `border: 2px solid #000`, `border-radius: 6px`, `min-height: 44px`, `font-family: var(--font-pixel)`.
  - Dismiss control: secondary button or close icon, `min-height: 44px`, calls `onDismiss`.
  - `onAdd` handler: clone stack, set `forkedFrom: { name: stack.name, version: stack.version }`, generate new id via `crypto.randomUUID()`, call `saveStack`, then invoke parent callback. No record rows copied.
  - No DB write until `onAdd` fires. No `dangerouslySetInnerHTML` or `innerHTML` with stack content.
  - _Requirements: 4.1, 4.2, 4.3, 5.1, 5.2, 5.3, 14.1, 14.3_

- [x] 4. Implement share-link detection and decoding
  - Create `src/share/linkHandler.ts` with `detectAndDecodeFragment` per DS-DECODE-LINK.
  - Algorithm: read `window.location.hash.slice(1)`; return `{ kind: "none" }` if empty; `codec.decode` → return `{ kind: "error" }` on failure; `JSON.parse` in try/catch → return `{ kind: "error" }` on `SyntaxError`; try `StackSchema.parse` → return `{ kind: "stack" }`; try `OrderFormPayloadSchema.parse` → return `{ kind: "orderForm" }`; both fail → return `{ kind: "error", message: "unrecognised fragment content" }`.
  - Export `LinkDecodeResult` discriminated union type.
  - Function never writes to the database regardless of outcome.
  - Modify `src/App.tsx` to add a `useEffect(() => { detectAndDecodeFragment().then(...) }, [])` that runs once on mount and surfaces `SharePreviewCard` for `kind: "stack"` and `OrderFormViewer` for `kind: "orderForm"`.
  - _Requirements: 3.1, 3.2, 3.3, 12.4, 14.2_

- [x] 5. Implement order form utilities
  - Create `src/share/orderForm.ts` with types, schemas, and functions per DS-ORDER.
  - Export `Catalog`, `CatalogSchema`, `OrderData`, `OrderDataSchema`, `OrderFormPayload`, `OrderFormPayloadSchema`.
  - `buildOrderFormUrl`: extract `stack.collections[collectionName].fields`, assemble `Catalog`, `codec.encode`; throw descriptive error on overflow; return `baseUrl + "#" + encoded`. No record data included.
  - `buildOrderCode`: `codec.encode(JSON.stringify(orderData))`; on overflow drop non-required fields and retry once; return base64url string.
  - `composeWaMessage`: iterate `catalog.fields` in order, append `{label ?? name}: {value}` per non-empty field, append `Order code: {orderCode}` last; truncate field lines from the end (preserving the order-code line) until total ≤ 4096 chars.
  - `sendOrder`: call `buildOrderCode` → `composeWaMessage` → `window.open("https://wa.me/${ownerPhone}?text=${encodeURIComponent(message)}", "_blank")`; no `fetch` or network API calls.
  - _Requirements: 8.1, 8.2, 8.3, 10.1, 10.2, 10.3, 10.4, 10.5, 12.1, 14.1, 14.3, 14.4_

- [x] 6. Implement order form viewer UI
  - Create `src/ui/OrderFormViewer.tsx` with the `OrderFormViewer` component per DS-ORDER.
  - Render `.retro-card` outer container, collection name heading in `font-pixel`, one input per field in `catalog.fields` using card-engine input components (`TextInputC`, `NumberInputC`, `DatePickerC`, `DropdownC`, `CheckboxC`) all with `min-height: 44px`.
  - No build-mode controls, no edit handles, no long-press affordances, no `EditSheet`, no `BuildMode` toolbar.
  - "Send Order" button: `.retro-btn`, `min-height: 44px`; on press collect field values, generate `orderId: crypto.randomUUID()`, call `onSend({ catalogCollectionName, fields, orderId })`.
  - _Requirements: 9.1, 9.2, 9.3, 10.4, 14.3_

- [x] 7. Implement order import logic and UI
  - [x] 7.1 Implement `src/share/orderImport.ts` with `decodeOrderCode` and `confirmImport` per DS-IMPORT.
    - `decodeOrderCode` five-step algorithm: (1) `codec.decode` → `{ status: "error" }` on failure, no DB touched; (2) `JSON.parse` in try/catch → `{ status: "error" }` on `SyntaxError`; (3) `OrderDataSchema.parse` → `{ status: "error" }` on `ZodError`; (4) `listImports(stackId, db)` and filter `row.orderCode === raw` → `{ status: "duplicate" }` if found; (5) check money/number field conformance → `{ status: "priceMismatch", fields }` if any mismatch; else `{ status: "ok" }`. No DB write at any step.
    - `confirmImport`: call `insertRecord` and `insertImport` atomically in a single Dexie `'rw'` transaction.
    - Export `ImportResult` discriminated union type.
    - No network requests, no `eval`, no `innerHTML` with encoded content.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 12.3, 14.1, 14.2, 14.3, 14.6_
  - [x] 7.2 Implement `src/ui/OrderImportSheet.tsx` with the `OrderImportSheet` component per DS-IMPORT.
    - `.retro-card` container, "Import Order" heading in `font-pixel`, `<textarea>` (`min-height: 44px; border: 2px solid #000`), "Import" button (`.retro-btn`, `min-height: 44px`).
    - State-machine on press: **error** → show error message; **duplicate** → show "⚠ This order has already been imported."; **priceMismatch** → show warning with field names and "Confirm" button (`.retro-btn`, `min-height: 44px`) that calls `confirmImport` then `onClose`; **ok** → call `confirmImport` then `onClose`.
    - _Requirements: 11.3, 11.5, 11.7, 11.8, 11.9_

- [x] 8. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Implement property-based tests
  - [x] 9.1 Create `src/share/share.test.ts` with codec round-trip and rejection properties per DS-TST.
    - Import `stackArbitrary` from `src/engine/engine.test.ts`, `encode`/`decode` from `src/share/codec.ts`, `buildShareUrl` from `src/share/stackShare.ts`, `composeWaMessage`, `buildOrderCode`, `OrderDataSchema` from `src/share/orderForm.ts`, `decodeOrderCode`, `confirmImport` from `src/share/orderImport.ts`.
    - Define `orderDataArbitrary` using `fc.record` with `catalogCollectionName`, `fields` via `fc.dictionary`, and `orderId`.
    - **Property 1** (stack codec round-trip, 50 runs): encode stack JSON → decode → assert identity. Tag `// Feature: whatsapp-sharing, Property 1: Stack codec round-trip`.
    - **Property 3** (invalid base64url rejected, 100 runs): `fc.string.filter(/[^A-Za-z0-9\-_]/)` → `decode` → assert `result.ok === false`. Tag `// Feature: whatsapp-sharing, Property 3: Invalid base64url rejected`.
    - _Requirements: 13.1, 13.3, 1.6_
  - [x] 9.2 Add order-code and share-URL properties to `src/share/share.test.ts`.
    - **Property 2** (order code round-trip, 50 runs): encode order JSON → decode → `OrderDataSchema.parse` → assert deep equality. Tag `// Feature: whatsapp-sharing, Property 2: Order code round-trip`.
    - **Property 4** (share URL never contains record data, 50 runs): `stackArbitrary` → `buildShareUrl` → decode fragment → `StackSchema.parse` succeeds → assert no `recordRows` key. Tag `// Feature: whatsapp-sharing, Property 4: Share URL never contains record data`.
    - **Property 5** (message within WhatsApp limit, 100 runs): `fc.tuple(orderDataArbitrary, fc.string(...))` → `composeWaMessage` → assert `message.length <= 4096`. Tag `// Feature: whatsapp-sharing, Property 5: Composed message within WhatsApp limit`.
    - _Requirements: 13.2, 7.1, 7.2, 10.3_
  - [x] 9.3 Add duplicate-detection and forkedFrom properties to `src/share/share.test.ts`.
    - **Property 6** (duplicate always detected, 50 runs): insert via `confirmImport` with `fake-indexeddb`, call `decodeOrderCode` again → assert `{ status: "duplicate" }`. Tag `// Feature: whatsapp-sharing, Property 6: Duplicate order code always detected`.
    - **Property 7** (forkedFrom set correctly, 50 runs): simulate `onAdd` logic → assert saved stack has `forkedFrom` equal to `{ name: stack.name, version: stack.version }`. Tag `// Feature: whatsapp-sharing, Property 7: forkedFrom set correctly on import`.
    - Add `fake-indexeddb` to `devDependencies` in `package.json` if not already present and configure for in-memory Dexie in the test file.
    - _Requirements: 11.4, 11.5, 5.1_

- [x] 10. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- Property tests (tasks 9.1–9.3) require `fake-indexeddb` in `devDependencies` for Property 6; no `jsdom` environment flag is needed for codec and stack properties.
- `src/share/codec.ts` has no dependencies on any other local module — it must be implemented first.
- Tasks 2 and 5 can be implemented in parallel after Task 1; Tasks 3, 4, and 6 can be implemented in parallel after their respective dependencies.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2", "5"] },
    { "id": 2, "tasks": ["3", "4", "6", "7.1"] },
    { "id": 3, "tasks": ["7.2"] },
    { "id": 4, "tasks": ["8"] },
    { "id": 5, "tasks": ["9.1", "9.2", "9.3"] },
    { "id": 6, "tasks": ["10"] }
  ]
}
```
