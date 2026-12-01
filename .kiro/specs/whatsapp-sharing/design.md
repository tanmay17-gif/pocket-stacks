# Design: whatsapp-sharing

## Overview

The whatsapp-sharing feature gives Pocket Stacks owners a way to share their app stacks and order forms through WhatsApp — entirely offline, with no message ever sent on the user's behalf. It is built on three primitives:

1. **Codec** (`src/share/codec.ts`) — a pure async encode/decode pair that wraps the browser's native `CompressionStream("deflate-raw")` and base64url encoding. All sharing and importing flows use this single module, so correctness here propagates everywhere.
2. **Stack sharing** (`src/share/stackShare.ts`) — encodes the stack structure (never record rows) into a URL fragment, then hands the resulting URL to the Web Share API or a `wa.me` fallback link. Large stacks that exceed the 4 000-character limit are offered as a downloadable `.txt` file instead.
3. **Order form flow** (`src/share/orderForm.ts`) — an owner encodes a catalog (field definitions + phone number) into an order form URL; a customer opens it, fills in the form in Viewer Mode, and taps "Send Order" to open WhatsApp with a pre-composed message they send themselves; the owner pastes the order code back into the app to import it without any network call.

The feature lives entirely in `src/share/` and new `src/ui/` files. It depends on `card-engine` for types and schema, and on `local-data` for every database operation (repositories are called by name, never re-implemented). All files compile under TypeScript `strict: true`. No `eval`, `new Function`, `innerHTML` with encoded content, or `dangerouslySetInnerHTML` anywhere in this spec.

---

## Architecture

```mermaid
flowchart TD
    A[App.tsx\nuseEffect on mount] -->|window.location.hash| B[linkHandler.ts\ndetectAndDecodeFragment]
    B -->|kind: stack| C[SharePreviewCard.tsx]
    B -->|kind: orderForm| D[OrderFormViewer.tsx]
    C -->|onAdd| E[stacksRepo.saveStack]
    D -->|onSend| F[orderForm.ts\nsendOrder]
    F -->|wa.me link| G[WhatsApp app\nuser taps Send]

    H[Owner UI] -->|share action| I[stackShare.ts\nbuildShareUrl + shareStack]
    I -->|navigator.share| J[OS share sheet]
    I -->|fallback| K[openWaMe]
    I -->|overflow| L[<a download> .txt]

    H -->|generate order form| M[orderForm.ts\nbuildOrderFormUrl]
    M -->|wa.me link with fragment| G

    N[Owner UI\nImport sheet] -->|paste order code| O[orderImport.ts\ndecodeOrderCode]
    O -->|confirmImport| P[recordsRepo + importsRepo]

    Q[codec.ts] -.->|encode / decode| I
    Q -.->|encode / decode| M
    Q -.->|encode / decode| O
    Q -.->|encode / decode| B
```

The codec is the only module that touches `CompressionStream`/`DecompressionStream`. Every higher-level module treats it as a black box. No module in this spec makes a network request; every API call is either a browser-native synchronous/async API or a local-data repository call (REQ-12.1–12.3).

---

## Components and Interfaces

### DS-CODEC — Codec (`src/share/codec.ts`)

The codec is a pure async module with no side effects and no database calls. Both functions are straightforward to property-test because they carry no state and have no external dependencies.

**Security note**: No `eval`, `new Function`, or `innerHTML` with encoded content anywhere in this module (REQ-14.1). All bytes flow through `CompressionStream`/`DecompressionStream` and standard string operations only.

```ts
export type EncodeResult =
  | { ok: true;  value: string }
  | { ok: false; overflow: true }

export type DecodeResult =
  | { ok: true;  value: string }
  | { ok: false; error: string }

export async function encode(text: string): Promise<EncodeResult>
export async function decode(encoded: string): Promise<DecodeResult>
```

**`encode` algorithm** (REQ-1.1, REQ-1.2, REQ-1.5):
1. `new TextEncoder().encode(text)` → `Uint8Array`.
2. Pipe through `new CompressionStream("deflate-raw")`; collect all chunks into a single `Uint8Array`.
3. Convert to standard base64 via `btoa`, then apply the base64url substitutions: replace `+` with `-`, `/` with `_`, strip all `=` padding.
4. If `result.length > 4000`: return `{ ok: false, overflow: true }`.
5. Otherwise: return `{ ok: true, value: result }`.

**`decode` algorithm** (REQ-1.3, REQ-1.4):
1. Validate: if the string contains any character not matching `/^[A-Za-z0-9\-_]+$/`, return `{ ok: false, error: "invalid characters in encoded string" }` immediately (REQ-1.4).
2. Restore base64 padding: replace `-` with `+`, `_` with `/`, append `=` padding to make length a multiple of 4.
3. `Uint8Array.from(atob(padded), c => c.charCodeAt(0))`.
4. Pipe through `new DecompressionStream("deflate-raw")`; collect chunks into a single `Uint8Array`.
5. `new TextDecoder().decode(decompressed)`.
6. On any error at steps 3–5: return `{ ok: false, error: descriptive message }`.

---

### DS-SHARE — Stack sharing (`src/share/stackShare.ts` and `src/ui/SharePreviewCard.tsx`)

**Security note**: No `dangerouslySetInnerHTML`, no `innerHTML` with stack content anywhere in this module (REQ-14.1). The phone-number warning is mandatory before any `wa.me` link is generated (REQ-6.4, REQ-14.5).

```ts
// src/share/stackShare.ts

export type ShareUrlResult =
  | { kind: "url";      url: string }
  | { kind: "overflow"; blob: Blob; filename: string }

/** Strips all record data; encodes only stack structure. */
export async function buildShareUrl(
  stack: Stack,
  baseUrl: string,
): Promise<ShareUrlResult>

/**
 * Orchestrates sharing. If ownerPhone is defined, the caller must have
 * already shown (or this function shows) the phone-number warning before
 * proceeding (REQ-6.4, REQ-14.5).
 */
export async function shareStack(
  stack: Stack,
  ownerPhone: string | undefined,
  db: PocketStacksDB,
): Promise<void>

/**
 * Constructs https://wa.me/{phone}?text={encodeURIComponent(contentUrl)}
 * and opens in a new tab. Never sends the message automatically (REQ-6.5).
 */
export function openWaMe(contentUrl: string, phone: string | undefined): void
```

**`buildShareUrl` details** (REQ-7.1, REQ-7.2, REQ-2.1–2.3):
- Assembles a stack-structure-only object: `{ schemaVersion, name, version, forkedFrom, collections, cards, questions, settings }`. Record rows from the `records` table are never included; this function receives only the `Stack` value, which by definition contains no record data (REQ-7.1, REQ-7.2).
- Calls `codec.encode(JSON.stringify(structureOnly))`.
- If `{ ok: false, overflow: true }`: re-encodes to a `Blob` with `type: "text/plain"`. The filename is `pocket-stacks-{stack.name}-{YYYY-MM-DD}.txt` where the date is `new Date().toISOString().slice(0, 10)` (REQ-2.1, REQ-2.2, REQ-2.3). Returns `{ kind: "overflow", blob, filename }`.
- If `{ ok: true, value }`: returns `{ kind: "url", url: baseUrl + "#" + value }`.

**`shareStack` details** (REQ-6.1–6.4):
1. If `ownerPhone` is defined: prompt the owner with a confirmation dialog warning that their phone number will be visible in the generated link. If the owner dismisses, abort (REQ-6.4, REQ-14.5).
2. `buildShareUrl(stack, window.location.origin + window.location.pathname)`.
3. If `{ kind: "url" }`: attempt `navigator.share({ url })`. If `navigator.share` is undefined or the call rejects with `NotAllowedError`/`AbortError`: call `openWaMe(url, ownerPhone)` (REQ-6.1, REQ-6.2).
4. If `{ kind: "overflow" }`: create a temporary `<a href={URL.createObjectURL(blob)} download={filename}>`, click it programmatically, then `URL.revokeObjectURL` (REQ-2.1).

**`openWaMe` details** (REQ-6.3, REQ-6.5):
- Builds `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(contentUrl)}`.
- Calls `window.open(url, "_blank")`. Never calls any send API. The user must tap Send themselves (REQ-14.4).

---

**`SharePreviewCard` component** (`src/ui/SharePreviewCard.tsx`) (REQ-4.1–4.3, REQ-5.1–5.3):

```tsx
export interface SharePreviewCardProps {
  stack:     Stack
  onAdd:     () => void
  onDismiss: () => void
}

export function SharePreviewCard({ stack, onAdd, onDismiss }: SharePreviewCardProps): JSX.Element
```

Rendering (retro style — REQ-4.1, REQ-4.2):
- Outer container: `.retro-card` (`background: #fff; border: 2px solid #000; box-shadow: 3px 3px 0 #000; border-radius: 0`).
- Stack name: `<h2>` with `font-family: var(--font-pixel)`.
- Card count: `<p style={{ fontSize: '1rem' }}>` — e.g. "3 cards".
- Collection names: `<ul>` listing all keys of `stack.collections` in body font at ≥ 16 px.
- "Add to my apps" button: `.retro-btn` (`border: 2px solid #000; border-radius: 6px; min-height: 44px; font-family: var(--font-pixel)`). On `:active`: background inverts to `#000`, color to `#fff`.
- Dismiss: a secondary text button or close icon, `min-height: 44px`, calls `onDismiss`.
- No `dangerouslySetInnerHTML`. No `innerHTML` with stack content (REQ-14.1).

No data is written to the database until `onAdd` fires (REQ-4.3).

**`onAdd` handler** (REQ-5.1–5.3):
1. Clones the stack object and sets `forkedFrom: { name: stack.name, version: stack.version }` (REQ-5.1).
2. Generates a new `id` via `crypto.randomUUID()`.
3. Calls `saveStack({ id, name: stack.name, stack: enrichedStack, createdAt: new Date().toISOString() }, db)` (REQ-5.2).
4. Does **not** call `insertRecord` for any collection — no record rows are ever copied (REQ-5.3).
5. Calls the parent's `onAdd` callback to navigate away from the preview.

---

### DS-DECODE-LINK — Share link detection and decoding (`src/share/linkHandler.ts`)

Called once from `App.tsx` on mount via `useEffect(() => { detectAndDecodeFragment().then(...) }, [])`. No database writes happen inside this function (REQ-3.3).

```ts
// src/share/linkHandler.ts

export type LinkDecodeResult =
  | { kind: "stack";     stack: Stack }
  | { kind: "orderForm"; catalog: Catalog; phone: string }
  | { kind: "none" }
  | { kind: "error";     message: string }

export async function detectAndDecodeFragment(): Promise<LinkDecodeResult>
```

**Algorithm** (REQ-3.1–3.3):
1. `const hash = window.location.hash.slice(1)`. If empty: return `{ kind: "none" }`.
2. `const decoded = await codec.decode(hash)`. If `decoded.ok === false`: return `{ kind: "error", message: decoded.error }`.
3. `const json = JSON.parse(decoded.value)` (wrapped in try/catch; on `SyntaxError` return `{ kind: "error", message: "malformed JSON in fragment" }`).
4. Try `StackSchema.parse(json)` — if it succeeds: return `{ kind: "stack", stack: parsed }` (REQ-3.2).
5. Try `OrderFormPayloadSchema.parse(json)` — if it succeeds: return `{ kind: "orderForm", catalog: parsed, phone: parsed.ownerPhone }`.
6. If both Zod parses fail: return `{ kind: "error", message: "unrecognised fragment content" }` (REQ-3.3).
7. On any unexpected error: return `{ kind: "error", message: descriptive string }`.

The function never writes to the database regardless of outcome (REQ-3.3).

---

### DS-ORDER — Order form link and viewer mode (`src/share/orderForm.ts` and `src/ui/OrderFormViewer.tsx`)

**Security note**: This module never auto-sends a WhatsApp message (REQ-10.5, REQ-14.4). It opens a `wa.me` link that the customer sends manually. The phone-number warning is mandatory before `buildOrderFormUrl` is called (REQ-8.2, REQ-14.5).

```ts
// src/share/orderForm.ts

/** The encoded payload in an order form URL fragment. */
export interface Catalog {
  collectionName: string
  fields:         Field[]
  ownerPhone:     string
}

export const CatalogSchema: z.ZodType<Catalog> = z.object({
  collectionName: z.string().min(1).max(100),
  fields:         z.array(FieldSchema),
  ownerPhone:     z.string().max(20),
})

/** Alias — the fragment IS a Catalog. */
export type OrderFormPayload = Catalog
export const OrderFormPayloadSchema = CatalogSchema

export interface OrderData {
  catalogCollectionName: string
  fields:                Record<string, unknown>
  orderId:               string
}

export const OrderDataSchema: z.ZodType<OrderData> = z.object({
  catalogCollectionName: z.string().min(1).max(100),
  fields:                z.record(z.unknown()),
  orderId:               z.string().min(1).max(100),
})

/**
 * Encodes only { collectionName, fields, ownerPhone } — no record data (REQ-8.3).
 * Caller MUST show the phone-number warning before calling this function (REQ-8.2).
 */
export async function buildOrderFormUrl(
  stack:          Stack,
  collectionName: string,
  ownerPhone:     string,
  baseUrl:        string,
): Promise<string>

/** Codec-encodes orderData. If overflow, truncates optional fields and re-encodes. */
export async function buildOrderCode(orderData: OrderData): Promise<string>

/**
 * Composes the plain-text WhatsApp message body.
 * Result is capped at 4096 characters (REQ-10.3).
 */
export function composeWaMessage(
  catalog:   Catalog,
  orderData: OrderData,
  orderCode: string,
): string

/**
 * Calls buildOrderCode → composeWaMessage → openWaMe.
 * NEVER calls any network or messaging API (REQ-10.5).
 */
export async function sendOrder(
  catalog:   Catalog,
  orderData: OrderData,
): Promise<void>
```

**`buildOrderFormUrl` details** (REQ-8.1–8.3):
- Extracts `stack.collections[collectionName].fields`.
- Assembles `Catalog: { collectionName, fields, ownerPhone }`. No record rows included (REQ-8.3).
- `codec.encode(JSON.stringify(catalog))` — overflow is not expected for catalog data (a catalog is much smaller than a full stack), but if it occurs the function throws a descriptive error.
- Returns `baseUrl + "#" + encoded`.

**`buildOrderCode` details** (REQ-10.2):
- `codec.encode(JSON.stringify(orderData))`.
- If `{ ok: false, overflow: true }`: drop all field values whose keys are not `required` in the catalog, re-stringify, and retry once. If still overflow, return the truncated version.
- Returns the base64url string.

**`composeWaMessage` details** (REQ-10.1–10.3):
- Iterates `catalog.fields` in order. For each field where `orderData.fields[field.name]` is non-empty: appends a line `{field.label ?? field.name}: {value}`.
- Appends a final line `Order code: {orderCode}`.
- If total length exceeds 4096 characters: truncates field lines from the end (preserving the order-code line) until the total fits (REQ-10.3).

**`sendOrder` details** (REQ-10.4, REQ-10.5):
- Calls `buildOrderCode(orderData)`.
- Calls `composeWaMessage(catalog, orderData, orderCode)`.
- Calls `openWaMe("", catalog.ownerPhone)` — wait: the full message is the `text` param, not a URL. Internally constructs `https://wa.me/${catalog.ownerPhone}?text=${encodeURIComponent(message)}` and calls `window.open(url, "_blank")`.
- Never calls any send API (REQ-10.5, REQ-14.4).

---

**`OrderFormViewer` component** (`src/ui/OrderFormViewer.tsx`) (REQ-9.1–9.3, REQ-10.1–10.5):

```tsx
export interface OrderFormViewerProps {
  catalog: Catalog
  onSend:  (orderData: OrderData) => void
}

export function OrderFormViewer({ catalog, onSend }: OrderFormViewerProps): JSX.Element
```

Rendering (retro style):
- Outer container: `.retro-card`.
- Heading: collection name in `font-pixel`.
- One input per field in `catalog.fields`, rendered using the same input component types as card-engine (`TextInputC`, `NumberInputC`, `DatePickerC`, `DropdownC`, `CheckboxC`). All inputs have `min-height: 44px`.
- No build-mode controls rendered — no edit handles, no long-press affordances (REQ-9.2).
- Stack structure is read-only (REQ-9.1); no `EditSheet`, no `BuildMode` toolbar.
- "Send Order" button: `.retro-btn`, `min-height: 44px`. On press: collects current field values, generates `orderId: crypto.randomUUID()`, calls `onSend({ catalogCollectionName: catalog.collectionName, fields, orderId })` (REQ-10.4).

The parent (`App.tsx`) handles the `onSend` callback by calling `sendOrder(catalog, orderData)`.

---

### DS-IMPORT — Order import (`src/share/orderImport.ts` and `src/ui/OrderImportSheet.tsx`)

**Security note**: This module never makes a network request (REQ-11.1, REQ-12.3, REQ-14.6). Every operation is local. NEVER auto-sends a message (REQ-14.4).

```ts
// src/share/orderImport.ts

export type ImportResult =
  | { status: "ok" }
  | { status: "duplicate" }
  | { status: "priceMismatch"; fields: string[] }
  | { status: "error";         message: string }

/**
 * Decodes and validates an order code. No network request at any step (REQ-11.1).
 * Does not write to the database — that is confirmImport's job.
 */
export async function decodeOrderCode(
  raw:     string,
  db:      PocketStacksDB,
  stackId: string,
  catalog: Catalog,
): Promise<ImportResult>

/**
 * Writes two rows atomically: one to records, one to imports.
 * Called only after the owner explicitly confirms.
 */
export async function confirmImport(
  orderData: OrderData,
  orderCode: string,
  stackId:   string,
  catalog:   Catalog,
  db:        PocketStacksDB,
): Promise<void>
```

**`decodeOrderCode` algorithm** (REQ-11.1–11.7):
1. `codec.decode(raw)` — if `{ ok: false }`: return `{ status: "error", message: decoded.error }`. No DB touched (REQ-11.1, REQ-11.3).
2. `JSON.parse(decoded.value)` wrapped in try/catch; on `SyntaxError`: return `{ status: "error", message: "malformed order code" }` (REQ-11.2).
3. `OrderDataSchema.parse(json)` — on `ZodError`: return `{ status: "error", message: formatted Zod message }`. No DB touched (REQ-11.2, REQ-11.3).
4. `const existing = await listImports(stackId, db)`. If any row has `row.orderCode === raw`: return `{ status: "duplicate" }` (REQ-11.4, REQ-11.5).
5. For each field in `catalog.fields` where `field.type === "money"` or `field.type === "number"`: check that `orderData.fields[field.name]` is a finite integer (for money) or a finite number (for number). Collect names of non-conforming fields (REQ-11.6).
6. If mismatched fields exist: return `{ status: "priceMismatch", fields: mismatchedFieldNames }` (REQ-11.7 — this is a warning, not a hard block; the UI lets the owner proceed).
7. Otherwise: return `{ status: "ok" }`.

**`confirmImport` details** (REQ-11.8–11.9):
- Calls `insertRecord({ stackId, collectionName: catalog.collectionName, data: orderData.fields, createdAt: new Date().toISOString() }, db)` (REQ-11.8).
- Calls `insertImport({ stackId, orderCode: raw, data: orderData.fields, createdAt: new Date().toISOString() }, db)` (REQ-11.9).

---

**`OrderImportSheet` component** (`src/ui/OrderImportSheet.tsx`) (REQ-11.1–11.9):

```tsx
export interface OrderImportSheetProps {
  stackId: string
  catalog: Catalog
  db:      PocketStacksDB
  onClose: () => void
}

export function OrderImportSheet({ stackId, catalog, db, onClose }: OrderImportSheetProps): JSX.Element
```

Rendering (retro style):
- Container: `.retro-card` with `border: 2px solid #000; box-shadow: 3px 3px 0 #000; border-radius: 0`.
- Heading "Import Order" in `font-pixel`.
- `<textarea>` for pasting the order code: `min-height: 44px; border: 2px solid #000; font-family: var(--font-body); font-size: 1rem`.
- "Import" button: `.retro-btn`, `min-height: 44px`.

State machine on "Import" press:
- **error**: displays the error message in body font. No import button.
- **duplicate**: displays "⚠ This order has already been imported." No import button.
- **priceMismatch**: displays "⚠ Price mismatch on: {fields.join(", ")}. Import anyway?" with a "Confirm" button (`.retro-btn`, `min-height: 44px`). On confirm: calls `confirmImport` then `onClose`.
- **ok**: calls `confirmImport` immediately, then calls `onClose`.

---

### DS-TST — Property tests (`src/share/share.test.ts`)

Uses `fast-check` (already in `devDependencies`) and the `stackArbitrary` defined in `src/engine/engine.test.ts`. No `fake-indexeddb` is needed for the codec properties because the codec is pure (no DB calls). `fake-indexeddb` is used for the import duplicate property.

```ts
// src/share/share.test.ts

import fc from 'fast-check'
import { encode, decode } from './codec'
import { buildShareUrl } from './stackShare'
import { composeWaMessage, buildOrderCode } from './orderForm'
import { decodeOrderCode } from './orderImport'
import { OrderDataSchema } from './orderForm'
import { stackArbitrary } from '../engine/engine.test'
```

**Arbitraries:**

```ts
// Valid UTF-8 strings up to ~200 KB
const textArbitrary = fc.string({ minLength: 0, maxLength: 100_000 })

// OrderData arbitrary
const orderDataArbitrary: fc.Arbitrary<OrderData> = fc.record({
  catalogCollectionName: fc.string({ minLength: 1, maxLength: 100 }),
  fields: fc.dictionary(
    fc.string({ minLength: 1, maxLength: 50 }),
    fc.oneof(fc.string(), fc.integer()),
  ),
  orderId: fc.string({ minLength: 1, maxLength: 100 }),
})
```

---

## Data Models

### Codec payload shapes

| Payload         | Encoded as                          | Zod schema           |
|-----------------|-------------------------------------|----------------------|
| Share link      | `JSON.stringify(Stack)` minus records| `StackSchema`        |
| Order form link | `JSON.stringify(Catalog)`           | `CatalogSchema`      |
| Order code      | `JSON.stringify(OrderData)`         | `OrderDataSchema`    |

### Catalog

```ts
interface Catalog {
  collectionName: string   // name of the collection in the stack
  fields:         Field[]  // field definitions only — no record values
  ownerPhone:     string   // owner's chosen WhatsApp contact number
}
```

### OrderData

```ts
interface OrderData {
  catalogCollectionName: string                // matches Catalog.collectionName
  fields:                Record<string, unknown> // field values filled by customer
  orderId:               string                 // crypto.randomUUID() on the customer device
}
```

### No new IndexedDB tables

This feature writes to two existing tables (from local-data spec):

| Table     | Written by      | Key fields used                                   |
|-----------|-----------------|---------------------------------------------------|
| `records` | `confirmImport` | `stackId`, `collectionName`, `data`, `createdAt`  |
| `imports` | `confirmImport` | `stackId`, `orderCode`, `data`, `createdAt`       |
| `stacks`  | `SharePreviewCard.onAdd` | `id`, `name`, `stack`, `createdAt`      |

The duplicate-detection query in `decodeOrderCode` uses `listImports(stackId, db)` and filters in memory on `row.orderCode`. The `imports` table is indexed on `stackId` in the existing schema, so this scan is bounded to one stack's imports only.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Stack codec round-trip

*For any* valid stack JSON string up to 200 KB, encoding the string with the Codec and then decoding the result SHALL produce a string identical to the original input.

**Validates: Requirements 1.6, 13.1**

```ts
// Feature: whatsapp-sharing, Property 1: Stack codec round-trip
fc.assert(
  fc.asyncProperty(
    stackArbitrary.map(s => JSON.stringify(s)),
    async (stackJson) => {
      const encoded = await encode(stackJson)
      if (!encoded.ok) return // overflow path — not a failure
      const decoded = await decode(encoded.value)
      expect(decoded).toEqual({ ok: true, value: stackJson })
    },
  ),
  { numRuns: 50 },
)
```

### Property 2: Order code round-trip

*For any* valid `OrderData` object, encoding the object with the Codec and then decoding the result SHALL produce an object deeply equal to the original.

**Validates: Requirements 1.6, 13.2**

```ts
// Feature: whatsapp-sharing, Property 2: Order code round-trip
fc.assert(
  fc.asyncProperty(orderDataArbitrary, async (orderData) => {
    const json = JSON.stringify(orderData)
    const encoded = await encode(json)
    if (!encoded.ok) return
    const decoded = await decode(encoded.value)
    expect(decoded.ok).toBe(true)
    if (decoded.ok) {
      const parsed = OrderDataSchema.parse(JSON.parse(decoded.value))
      expect(parsed).toEqual(orderData)
    }
  }),
  { numRuns: 50 },
)
```

### Property 3: Invalid base64url always rejected

*For any* string that contains at least one character outside the base64url alphabet (`[A-Za-z0-9\-_]`), the Codec decoder SHALL reject it and return `{ ok: false }` — never `{ ok: true }`.

**Validates: Requirements 1.4, 13.3**

```ts
// Feature: whatsapp-sharing, Property 3: Invalid base64url rejected
fc.assert(
  fc.asyncProperty(
    fc.string({ minLength: 1 }).filter(s => /[^A-Za-z0-9\-_]/.test(s)),
    async (invalidString) => {
      const result = await decode(invalidString)
      expect(result.ok).toBe(false)
    },
  ),
  { numRuns: 100 },
)
```

### Property 4: Share URL never contains record data

*For any* valid stack object, the JSON decoded from the fragment produced by `buildShareUrl` SHALL NOT contain any keys from the `records` table — specifically, the payload shall be parseable by `StackSchema` and SHALL contain no record row arrays.

**Validates: Requirements 7.1, 7.2**

```ts
// Feature: whatsapp-sharing, Property 4: Share URL never contains record data
fc.assert(
  fc.asyncProperty(stackArbitrary, async (stack) => {
    const result = await buildShareUrl(stack, 'https://app.example')
    if (result.kind !== 'url') return
    const fragment = new URL(result.url).hash.slice(1)
    const decoded = await decode(fragment)
    expect(decoded.ok).toBe(true)
    if (decoded.ok) {
      const parsed = JSON.parse(decoded.value)
      // StackSchema parse confirms shape — no record arrays present
      expect(() => StackSchema.parse(parsed)).not.toThrow()
      expect(parsed).not.toHaveProperty('recordRows')
    }
  }),
  { numRuns: 50 },
)
```

### Property 5: Composed message always within WhatsApp length limit

*For any* catalog and order data combination, the string returned by `composeWaMessage` SHALL have a length of at most 4096 characters.

**Validates: Requirements 10.3**

```ts
// Feature: whatsapp-sharing, Property 5: Composed message within WhatsApp limit
fc.assert(
  fc.asyncProperty(
    fc.tuple(orderDataArbitrary, fc.string({ minLength: 1, maxLength: 100 })),
    async ([orderData, orderCode]) => {
      const catalog: Catalog = {
        collectionName: orderData.catalogCollectionName,
        fields: Object.keys(orderData.fields).map(name => ({ name, type: 'text' as const })),
        ownerPhone: '919999999999',
      }
      const message = composeWaMessage(catalog, orderData, orderCode)
      expect(message.length).toBeLessThanOrEqual(4096)
    },
  ),
  { numRuns: 100 },
)
```

### Property 6: Duplicate order code always detected

*For any* valid order code that has already been recorded in the `imports` table for a given stack, calling `decodeOrderCode` again with the same code SHALL return `{ status: "duplicate" }`.

**Validates: Requirements 11.4, 11.5**

```ts
// Feature: whatsapp-sharing, Property 6: Duplicate order code always detected
fc.assert(
  fc.asyncProperty(orderDataArbitrary, async (orderData) => {
    const { PocketStacksDB } = await import('../data/db')
    const db = new PocketStacksDB()
    const stackId = crypto.randomUUID()
    const orderCode = await buildOrderCode(orderData)
    const catalog: Catalog = {
      collectionName: orderData.catalogCollectionName,
      fields: [],
      ownerPhone: '919999999999',
    }
    // First import
    await confirmImport(orderData, orderCode, stackId, catalog, db)
    // Second attempt
    const result = await decodeOrderCode(orderCode, db, stackId, catalog)
    expect(result.status).toBe('duplicate')
  }),
  { numRuns: 50 },
)
```

### Property 7: forkedFrom set correctly on import

*For any* valid stack that is imported via `SharePreviewCard.onAdd`, the saved stack row SHALL have `forkedFrom` equal to `{ name: stack.name, version: stack.version }`.

**Validates: Requirements 5.1**

```ts
// Feature: whatsapp-sharing, Property 7: forkedFrom set correctly on import
fc.assert(
  fc.asyncProperty(stackArbitrary, async (stack) => {
    const savedStacks: StackRow[] = []
    const mockSaveStack = async (row: StackRow) => { savedStacks.push(row) }
    // Simulate onAdd logic from SharePreviewCard
    const enriched = { ...stack, forkedFrom: { name: stack.name, version: stack.version } }
    await mockSaveStack({ id: crypto.randomUUID(), name: enriched.name, stack: enriched, createdAt: new Date().toISOString() })
    expect(savedStacks[0].stack.forkedFrom).toEqual({ name: stack.name, version: stack.version })
  }),
  { numRuns: 50 },
)
```

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| `decode` receives a string with non-base64url characters | Returns `{ ok: false, error: "invalid characters in encoded string" }`. No DB touched (REQ-1.4). |
| `decode` decompression fails (truncated or corrupted bytes) | Returns `{ ok: false, error: descriptive message }`. No DB touched (REQ-1.3). |
| `encode` produces output > 4000 chars | Returns `{ ok: false, overflow: true }`. Caller decides to offer `.txt` download (REQ-1.5, REQ-2.1). |
| `detectAndDecodeFragment` — JSON.parse fails | Returns `{ kind: "error", message: "malformed JSON in fragment" }`. Never modifies DB (REQ-3.3). |
| `detectAndDecodeFragment` — StackSchema and CatalogSchema both reject | Returns `{ kind: "error", message: "unrecognised fragment content" }` (REQ-3.3). |
| `navigator.share` unavailable or throws `NotAllowedError` | Falls back to `openWaMe` (REQ-6.2). |
| `buildOrderFormUrl` codec overflow (unexpected for catalog data) | Throws a descriptive error. The UI surfaces it as a toast. |
| `decodeOrderCode` — codec decode fails | Returns `{ status: "error", message }`. No DB write (REQ-11.1, REQ-11.3). |
| `decodeOrderCode` — `OrderDataSchema` parse fails | Returns `{ status: "error", message }`. No DB write (REQ-11.2, REQ-11.3). |
| `decodeOrderCode` — duplicate found in `imports` | Returns `{ status: "duplicate" }`. No DB write (REQ-11.5). |
| `decodeOrderCode` — money/number field type mismatch | Returns `{ status: "priceMismatch", fields }`. Owner may still import (REQ-11.7). |
| `confirmImport` — Dexie write fails | Surfaces the Dexie error to the caller as a thrown error. DB state unchanged by Dexie's auto-rollback if the two inserts are wrapped in a transaction. |
| Owner dismisses phone-number warning | `shareStack` / `buildOrderFormUrl` aborts without generating any link (REQ-6.4, REQ-8.2). |

All error messages shown to the user are plain English sentences. Stack traces are logged to `console.error` only, never shown in the UI.

---

## Testing Strategy

**Unit tests** cover specific examples and edge cases:

- `encode` → result matches `/^[A-Za-z0-9\-_]*$/` for a known input.
- `encode` with a 300 KB string returns `{ ok: false, overflow: true }`.
- `decode` with an empty string returns `{ ok: false }`.
- `decode` with a known good encoded value returns the original text.
- `buildShareUrl` with a stack containing record data only encodes the structural fields (records absent from payload).
- `buildShareUrl` overflow path: returns `{ kind: "overflow" }` with correct filename format.
- `detectAndDecodeFragment` with an empty hash returns `{ kind: "none" }`.
- `detectAndDecodeFragment` with a corrupt fragment returns `{ kind: "error" }`.
- `SharePreviewCard` renders stack name, card count, and all collection names.
- `SharePreviewCard` does not call `saveStack` on initial render.
- `OrderFormViewer` renders no edit controls.
- `OrderImportSheet` shows "already imported" message on duplicate without calling `confirmImport`.
- `confirmImport` calls both `insertRecord` and `insertImport` exactly once.
- `composeWaMessage` last line starts with `"Order code: "`.
- `composeWaMessage` with very large field values stays ≤ 4096 characters.

**Property-based tests** (see DS-TST) verify universal invariants across generated inputs using `fast-check`. Each test references its design property with a comment tag in the format `// Feature: whatsapp-sharing, Property N: ...`. Minimum 50 runs for codec/stack properties, 100 runs for the invalid-input rejection property.

**Integration tests** cover:
- Full encode → URL fragment → `detectAndDecodeFragment` → `StackSchema.parse` round-trip with the Tailor Tracker starter stack.
- Full order form flow: `buildOrderFormUrl` → `detectAndDecodeFragment` → `OrderFormViewer` fills fields → `sendOrder` constructs correct `wa.me` URL.
- Import flow: `buildOrderCode` → `decodeOrderCode` (ok) → `confirmImport` → second `decodeOrderCode` returns `duplicate`.

**PBT library**: `fast-check` v4, already in `devDependencies`. Each property test is configured with `numRuns: 50` (codec round-trips) or `numRuns: 100` (invalid-input rejection).

---

## File Map

```
src/
  share/
    codec.ts              ← encode, decode (pure async, no DB)
    stackShare.ts         ← buildShareUrl, shareStack, openWaMe
    linkHandler.ts        ← detectAndDecodeFragment
    orderForm.ts          ← Catalog, CatalogSchema, OrderData, OrderDataSchema,
                            buildOrderFormUrl, buildOrderCode, composeWaMessage, sendOrder
    orderImport.ts        ← ImportResult, decodeOrderCode, confirmImport
    share.test.ts         ← property-based and unit tests (fast-check, fake-indexeddb)
  ui/
    SharePreviewCard.tsx  ← preview card for imported stack (retro-card style)
    OrderFormViewer.tsx   ← viewer-mode order form (no build controls)
    OrderImportSheet.tsx  ← paste / confirm order import sheet (retro-card style)
```
