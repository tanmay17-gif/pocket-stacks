# Design: landing-themes-photos

## Overview

This feature adds four things to Pocket Stacks, built on the existing schema, storefront and AI layers from `live-storefront`, `ai-builder` and `local-data`:

1. **Landing page** (`src/ui/LandingPage.tsx` + `src/landing/`): a first-visit screen with a Build_Box, four Example_Chips, a four-business Gallery, a three-step explainer and a privacy note. Routing between it and the Home_Screen is driven by one `Returning_Flag` row in the existing `settings` table.
2. **Five storefront themes** (`src/storefront/theme/themes.ts`, rewritten): the Theme_Registry grows from three ad-hoc entries (`default`, `warm`, `dark`) to five named Themes (`classic`, `modern`, `cafe`, `street`, `dark`) with layout and header metadata, keeping the three old ids as aliases so every published storefront keeps rendering.
3. **Product photos** (`src/photos/` new module + an `images` Dexie table + two new Storefront_API routes): an on-device pipeline that turns a picture into a small WebP/JPEG blob kept in IndexedDB, referenced from a `Product.imageId`, and uploaded only for photos on a storefront the owner publishes.
4. **Mobile toolbar** (`src/ui/BottomBar.tsx` new, `src/App.tsx` changed): the existing flex-wrap button row becomes a fixed bottom bar with a More menu.

Nothing here replaces the `live-storefront` publish/order flow, the `ai-builder` patch pipeline, or the `local-data` Dexie/backup layer; this design only extends their schemas and adds new modules beside them. The 1980s product this app's card-and-stack idea is modeled on is never named in this document, in code, or in UI text, per `.kiro/steering/product.md`.

### Research summary and sources

- **EXIF orientation and metadata stripping.** Re-encoding a decoded `ImageBitmap`/`canvas` to WebP or JPEG through `canvas.convertToBlob` / `OffscreenCanvas` never carries forward EXIF, ICC, XMP or GPS blocks — the canvas pixel buffer has no metadata channel, so metadata stripping is a side effect of re-encoding rather than a separate step. The orientation tag (`Orientation: 1-8`) must be read from the original bytes and applied as a rotate/flip of the canvas *before* drawing, because the browser's own `createImageBitmap` already auto-applies orientation in most engines but `drawImage` from a raw `<img>` does not consistently. Chromium's `createImageBitmap(blob, { imageOrientation: 'from-image' })` is the documented way to get consistent upright decoding. See [MDN createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/createImageBitmap).
- **WebP encode support detection.** There is no synchronous capability flag; the standard technique is a one-time `canvas.toDataURL('image/webp')` check against the `image/webp` prefix, cached for the session. See [MDN HTMLCanvasElement.toBlob](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob).
- **Magic bytes.** JPEG starts `FF D8 FF`; WebP is a RIFF container: bytes 0-3 are `RIFF`, bytes 8-11 are `WEBP` (the chunk size at 4-7 varies). Both checks are on raw `Uint8Array` prefixes, independent of any image-decoding library, which is why the Storefront_API can check them without decoding. See [RIFF/WebP container spec, developers.google.com/speed/webp](https://developers.google.com/speed/webp/docs/riff_container).
- **Contrast ratio math.** WCAG 2.x relative luminance and contrast ratio are closed-form functions of sRGB channel values (no external library needed): linearize each channel, combine with the 0.2126/0.7152/0.0722 weights, then `(L1+0.05)/(L2+0.05)`. See [WCAG 2.1 contrast minimum, w3.org](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html).
- **API Gateway HTTP API binary bodies.** HTTP API (v2) base64-encodes the body whenever the client's `Content-Type` is not in its default text-like list; `isBase64Encoded` on the event signals this, matching the existing `rawBodyOf` helper in `infra/storefrontHandler.ts`, which already decodes it. Binary responses need `isBase64Encoded: true` on the returned payload. See [API Gateway HTTP API payload format, docs.aws.amazon.com](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html).
- **DynamoDB item size for binary photos.** A 40 KB photo plus its small metadata attributes stays far under the 400 KB DynamoDB item limit, so storing the blob as a `Binary` attribute directly in `OrderStoreTable` (no S3) is sufficient and keeps the "one table" architecture from `live-storefront`. See [DynamoDB item size limits, docs.aws.amazon.com](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Limits.html).
- **`@fontsource` self-hosting.** `@fontsource/<family>` packages ship WOFF2 files plus generated `@font-face` CSS importable as a side-effecting module, satisfying the "shipped inside the app build" and "Latin subset" rules in Requirement 17 the same way `@fontsource/silkscreen` already does for the existing Classic Theme heading font (see `CREDITS.md`).

### Rate-limit numbers decided by this design

Requirement 12.14 leaves the Image_Rate_Limiter's exact numbers to design. They follow the shape of the existing `DEFAULT_PUBLISH_LIMIT` / `DEFAULT_ORDER_IP_LIMIT` in `src/storefront/server/service.ts:52-54`, reusing the same `RateLimit { max, windowSeconds }` shape and the same `incrementCounter` mechanism (no new infrastructure):

| Limit | Scope | max | windowSeconds | Rationale |
|---|---|---|---|---|
| `DEFAULT_IMAGE_IP_LIMIT` | per client IP (hashed) | 30 | 600 (10 min) | A real edit session uploads a handful of photos; 30 covers retries and a big product catalog without allowing bulk hosting abuse. Matches the order-create IP limit's order of magnitude (20/10min). |
| `DEFAULT_IMAGE_SHOP_LIMIT` | per shop (slug) | 60 | 600 (10 min) | Twice the per-IP limit, covering an owner retrying failed uploads from two tabs/devices while still bounding total writes to one shop per window. |

Both apply to `PUT` and `DELETE` on the Image_Endpoint (Requirement 12.14 says "writes"); `GET` is the public, unauthenticated, cache-friendly read path and is not rate-limited by this mechanism (Requirement 13 relies on `Cache-Control`/`ETag` instead).

---

## Architecture

```mermaid
flowchart TB
    subgraph Device["Owner's device"]
        LAND[Landing_Page] -->|Build_Box / Example_Chip / Gallery tap| AIB[AI_Builder]
        LAND -->|Gallery tap| SEED[Starter_Stack install]
        FLAG[(settings.returningFlag)] --> LAND
        AIB -->|Storefront incl. themeId| STK[Stack]
        SHOP[SHOP_Editor] -->|Theme_Picker| PREV[Theme_Preview]
        SHOP -->|Take/Choose photo| PIPE[Photo_Pipeline]
        PIPE --> IMGDB[(images table, IndexedDB)]
        PREV --> THEMES[Theme_Registry]
        STK --> PUB[Publisher]
        PUB -->|photos in use| UPLOAD[Photo upload queue, concurrency<=3]
        UPLOAD -->|PUT image| API
        PUB -->|publish/update| API[Storefront_API]
        BAR[Bottom_Bar + More_Menu] --> SHOP
    end
    API --> LAM[Lambda, Node 22]
    LAM --> DDB[(DynamoDB OrderStoreTable: + Image_Item)]
    subgraph CustomerDevice["Customer browser"]
        CP[Customer_Page] --> THEMES
        CP -->|GET image, cached| API
    end
```

This reuses the `live-storefront` architecture (one HTTP API, one Lambda, one DynamoDB table) and the `ai-builder` patch pipeline unchanged. New pieces are additive: a `src/landing/` module, a rewritten `src/storefront/theme/themes.ts`, a new `src/photos/` module plus an `images` Dexie table, two new Image_Endpoint routes inside the existing Lambda, and a new `src/ui/BottomBar.tsx`.

### Module layout

```
src/
  landing/
    LandingPage.tsx        Build_Box, Example_Chips, three-step section, privacy note
    gallery.ts             Gallery data (4 businesses), install-on-tap logic
    returningFlag.ts       get/set Returning_Flag in settings table
    speech.ts              Web Speech API wrapper with feature-detect fallback
  photos/
    pipeline.ts            decode -> orient -> scale -> encode -> size-fit loop (pure where possible)
    constants.ts           MAX_SIDE_PX, MAX_BYTES, MIN_SIDE_PX, MAX_SOURCE_BYTES (shared with Storefront_API)
    magicBytes.ts           MIME <-> magic-byte check (shared by client validation and server)
    imageStore.ts           Dexie images table CRUD + garbage collection on no-longer-referenced rows
  storefront/
    theme/
      themes.ts              rewritten Theme_Registry (5 Themes + legacy aliases + resolver)
    server/
      images.ts               image PUT/DELETE/GET service logic, shared by Lambda and Local_Dev_API
  ui/
    BottomBar.tsx            Bottom_Bar + More_Menu
    ThemePicker.tsx           Theme_Picker control inside ShopEditor
    ThemePreview.tsx          scoped-CSS-variable live preview
    PhotoField.tsx            Take/Choose/Remove photo control on a Product row
  stacks/
    salon.json, grocery.json  two new Starter_Stacks
infra/
  storefrontHandler.ts        + image routes wired into the existing route table
  server/ddbAdapter.ts        + image item get/put/delete
```

---

## Components and Interfaces

### 1. Landing page and routing

```ts
// src/landing/returningFlag.ts
export const RETURNING_FLAG_KEY = 'returningFlag'
export function hasReturningFlag(db: PocketStacksDB): Promise<boolean>
export function setReturningFlag(db: PocketStacksDB): Promise<void>
/** True when the device already holds data that implies prior use (REQ-2.4). */
export function deviceLooksUsed(stacks: StackRow[], recordCount: number, billCount: number, publicationCount: number): boolean
```

`App.tsx`'s top-level component reads `hasReturningFlag` once on mount (alongside the existing `seedStarters` call) and, when absent, runs `deviceLooksUsed` against the already-loaded `stacks`/`records`/`bills`/`publications` counts; if either says "returning", it calls `setReturningFlag` before the first paint decision and renders `HomeScreen`, otherwise it renders `LandingPage`. A pending Share_Link or order-form fragment (`detectAndDecodeFragment`, already computed on mount in `App.tsx`) is checked first, ahead of both screens, matching the existing precedence of that check (Requirement 1.19).

```ts
// src/landing/gallery.ts
export interface GalleryEntry { id: string; stackModule: unknown; name: string; description: string; icon: string }
export const GALLERY: readonly GalleryEntry[] // cafe, tailor, salon, grocery — 4 entries, fixed order
/** Installs (if absent) and returns the Dexie id. Idempotent under repeated calls (REQ-3.8-3.10). */
export async function openGalleryBusiness(db: PocketStacksDB, entry: GalleryEntry): Promise<string>
```

`openGalleryBusiness` follows the existing `seedStarters` pattern (`src/data/seed.ts`): a fixed Dexie id per Gallery entry (`starter-salon`, `starter-grocery`, reusing `starter-cafe`/`starter-tailor-tracker`), `getStack` before `saveStack`, so N taps never create a second row. The café and tailor Starter_Stacks already exist (`src/stacks/cafe.json`, `tailor-tracker.json`); this feature adds `salon.json` and `grocery.json` in the same shape, each validated by the existing `loadStack`/`StackSchema` pipeline, with a Storefront (4-12 products, a Canonical_Theme_Id, `INR` currency, empty `whatsapp`, no `imageId`) per Requirement 3.5-3.7.

`LandingPage.tsx` renders the Build_Box (reusing the existing chat-send path — the same function `ChatEditor` calls to send a create request — so "pass the words to the AI_Builder through the existing create flow" in Requirement 1.8 is satisfied by calling that function directly, not a new one), the Example_Chips (a static array of ≤120-char strings), the Gallery (via `openGalleryBusiness`), the three-step list and the privacy note. `src/landing/speech.ts` wraps `window.SpeechRecognition ?? window.webkitSpeechRecognition`; its export is `undefined` when neither exists, and `LandingPage` conditionally renders the mic button only when it is defined.

### 2. Theme Registry

```ts
// src/storefront/theme/themes.ts
export type ThemeLayout = 'grid' | 'list'
export type HeaderStyle = 'centered' | 'banner' | 'split'
export const CANONICAL_THEME_IDS = ['classic', 'modern', 'cafe', 'street', 'dark'] as const
export type CanonicalThemeId = (typeof CANONICAL_THEME_IDS)[number]
export interface ThemeDefinition {
  id: CanonicalThemeId
  displayName: string
  layout: ThemeLayout
  headerStyle: HeaderStyle
  vars: ThemeVars                // same THEME_VAR_NAMES contract as today, every theme supplies all of them
  fontFiles: readonly string[]   // dynamic-import specifiers loaded only for the resolved theme (REQ-4.12)
}
export const THEME_REGISTRY: Readonly<Record<CanonicalThemeId, ThemeDefinition>>
const LEGACY_THEME_MAP: Readonly<Record<string, CanonicalThemeId>> = { default: 'modern', warm: 'cafe', dark: 'dark' }
export const FALLBACK_THEME_ID: CanonicalThemeId = 'modern'
/** Total: any string (including '__proto__', 'constructor', empty, unicode) maps to one of the 5 ids. */
export function resolveCanonicalThemeId(themeId: string): CanonicalThemeId
export function resolveTheme(themeId: string): ThemeDefinition
export function applyTheme(el: HTMLElement, def: ThemeDefinition): void   // style.setProperty, as today
```

`resolveCanonicalThemeId` is implemented with `Object.hasOwn` against `THEME_REGISTRY` and `LEGACY_THEME_MAP` — never `in` or bracket access without `hasOwn` — so inherited keys (`__proto__`, `constructor`, `toString`, `hasOwnProperty`) fall through to `FALLBACK_THEME_ID` (Requirement 6.4) exactly as the current `resolveThemeId` already guards against prototype keys. `resolveTheme` and `applyTheme` replace today's `resolveTheme`/`applyTheme`/`resolveThemeId`/`THEMES` exports; every caller (`CustomerPage.tsx`, `ThemePreview.tsx`, `ShopEditor.tsx`'s Theme_Picker) is updated to the new names and shape. The old `DEFAULT_THEME_ID`/`THEMES` exports are removed since `Stack_Schema` already stores `themeId` as an opaque string (Requirement 6.6 keeps that unchanged) and no other module depends on the old shape directly (checked: only `themes.ts` consumers listed above import from it).

Each `ThemeDefinition.vars` supplies the same `THEME_VAR_NAMES` set used today (Requirement 4.10); `classic` sets its `vars` to the literal values from `.kiro/steering/retro-style.md` (`#000`/`#fff`, 2px solid borders, 0 radius, hard offset shadow, Silkscreen heading font) per Requirement 4.6, and is the only theme whose palette is pinned by that steering document — the other four are free to use their own palette and are explicitly exempted from the retro palette rule (Requirement 18.1). `fontFiles` for each theme names its own `@fontsource/*` side-effecting import path; `CustomerPage.tsx`'s theme-loading effect dynamic-imports only the resolved theme's `fontFiles`, so the Customer_Bundle's static chunk graph does not include the other four themes' font imports (Requirement 4.12) — this mirrors the existing static-branch trick `storefrontClient.ts` already uses for `localDevApi` (`resolveTransport`'s `import('../localDevApi')`).

### 3. Theme Picker and Preview (SHOP_Editor)

```ts
// src/ui/ThemePicker.tsx
export function ThemePicker(props: { value: string; onChange: (id: CanonicalThemeId) => void }): JSX.Element
// renders a `role="radiogroup"` of 5 buttons (role="radio"), each >=44px, each resolved through
// resolveCanonicalThemeId so a stored legacy id shows the mapped option as checked (REQ-7.11)

// src/ui/ThemePreview.tsx
export function ThemePreview(props: { themeId: string; draft: Storefront }): JSX.Element
// wraps CustomerPage's product-list + header sub-components in a container div;
// applyTheme is called on that container ref only, never on document.documentElement,
// so the rest of the app keeps the Classic_Style (REQ-7.7)
```

`ShopEditor.tsx` adds the chosen `themeId` to its existing draft state (it already tracks `shopName`, `tagline`, `products`, etc. as one draft object per `src/storefront/shopEditor.ts`) and includes it in the single `setStorefront` patch + inverse it already builds on Save (Requirement 7.9 — no new patch type). `ThemePreview` re-renders synchronously from React state on every `ThemePicker` change, well under the 200 ms budget in Requirement 7.4, and performs no network call (it reads only the in-memory draft and `src/photos/imageStore.ts` for thumbnails).

### 4. Photo pipeline

```ts
// src/photos/constants.ts
export const MAX_SIDE_PX = 600
export const MIN_SIDE_PX = 160
export const MAX_PHOTO_BYTES = 40_960
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024
export const PHOTO_MIME_TYPES = ['image/webp', 'image/jpeg'] as const

// src/photos/pipeline.ts
export type PhotoPipelineError = 'not_an_image' | 'too_large_source' | 'could_not_fit'
export type PhotoPipelineResult =
  | { ok: true; blob: Blob; width: number; height: number; mimeType: 'image/webp' | 'image/jpeg' }
  | { ok: false; error: PhotoPipelineError }
export async function processPicture(file: File, canSupportWebp: () => Promise<boolean>): Promise<PhotoPipelineResult>
```

`processPicture`: rejects `file.size > MAX_SOURCE_BYTES` before any decode (Requirement 9.11); decodes with `createImageBitmap(file, { imageOrientation: 'from-image' })`, catching decode failure as `not_an_image` (Requirement 9.10); computes target dimensions by scaling so the longer side is `min(longerSide, MAX_SIDE_PX)` while preserving aspect ratio and never upscaling (Requirement 9.4); draws onto an `OffscreenCanvas`/`canvas` at that size (orientation already applied by `createImageBitmap`, so metadata-affecting pixels are never read again — Requirement 9.3); picks `image/webp` when `canSupportWebp()` resolves true, else `image/jpeg` (Requirements 9.5-9.6); then runs a quality/size-reduction loop: encode at quality 0.8, 0.6, 0.4, 0.2; if still over `MAX_PHOTO_BYTES` at quality 0.2, halve the pixel dimensions (not below `MIN_SIDE_PX` on the longer side) and retry the quality ladder; if no combination fits, return `{ ok: false, error: 'could_not_fit' }` (Requirements 9.7-9.8). Because the output always comes from a freshly drawn canvas re-encode, it carries no EXIF/XMP/IPTC/ICC/GPS/thumbnail data (Requirement 9.9) — canvas encoders do not emit these segments.

```ts
// src/photos/magicBytes.ts
export function sniffMimeType(bytes: Uint8Array): 'image/webp' | 'image/jpeg' | undefined
export function matchesMagicBytes(bytes: Uint8Array, mimeType: string): boolean
```

This module is imported by both `src/photos/pipeline.ts` (to self-check its own output before storing, defense in depth) and `infra/server/images.ts` (server-side validation), so the two sides check the identical byte patterns.

```ts
// src/photos/imageStore.ts
export interface ImageRow { id: string; stackId: string; blob: Blob; mimeType: string; width: number; height: number; byteSize: number; createdAt: string }
export async function saveImage(db: PocketStacksDB, stackId: string, result: { blob: Blob; width: number; height: number; mimeType: string }): Promise<string> // generates Image_Id via Web_Crypto, returns it
export async function getImage(db: PocketStacksDB, imageId: string): Promise<ImageRow | undefined>
export async function deleteImagesForStack(db: PocketStacksDB, stackId: string): Promise<void>
/** Deletes any Image_Row of `stackId` not referenced by the stack's current version or any stackVersions row's patch/inversePatch (REQ-10.6, 10.7). */
export async function garbageCollectUnreferencedImages(db: PocketStacksDB, stackId: string): Promise<void>
```

`db.ts` gains `this.version(3).stores({ images: '&id, stackId' })` (an additive Dexie version per the existing `version(2)` pattern, Requirement 10.2) and a new `images` table typed as `Dexie.Table<ImageRow, string>`. `Image_Id` generation uses `crypto.getRandomValues(new Uint8Array(16))` base64url-encoded (22 characters), matching the `Image_Id` schema. `garbageCollectUnreferencedImages` runs after every patch apply and after Undo/redo (hooked into `src/data/versionHistory.ts`'s `applyPatch`), scanning the current stack plus every `stackVersions` row's `patch`/`inversePatch` for `imageId` occurrences — mirroring how Undo already works by keeping full patch history, so a photo stays available to Undo/History exactly as long as some saved version can reference it.

`PhotoField.tsx` (used inside `ShopEditor.tsx` per product row) calls `processPicture`, then `saveImage` on success, showing a thumbnail via `URL.createObjectURL(row.blob)` and a "Remove photo" button that clears the draft product's `imageId` (Requirement 9.13); any `IndexedDB` write failure (quota exceeded) is caught around `saveImage`/`db.images.put` and surfaces the existing draft unchanged with a message, matching the `NoWhatsappError`-style error class pattern already used in `publisher.ts` (Requirement 10.15).

### 5. Schema changes

```ts
// src/schema/stack.ts additions
export const ProductSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(500),
  description: z.string().max(500),
  priceMinorUnits: z.number().int().min(0),
  category: z.string().min(1).max(500),
  emoji: z.string().max(16).optional(),
  available: z.boolean(),
  imageId: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/).optional(),   // NEW (REQ-10.3, 10.4)
})
// StorefrontSchema.themeId: unchanged — z.string().min(1).max(100) (REQ-6.6), still an opaque string
// StackSchema.schemaVersion: CURRENT_SCHEMA_VERSION becomes 3 (REQ-6.7)
```

The `imageId` regex is anchored (`^...$`) and character-class restricted, so a URL, a `data:` string, or any out-of-set character fails `.safeParse` — Zod's default behavior already strips unknown keys and rejects non-matching strings, satisfying Requirement 10.4 with no extra code.

```ts
// src/schema/migrations.ts additions
export const CURRENT_SCHEMA_VERSION = 3
/** v2 to v3: stamps the new schemaVersion and rewrites storefront.themeId from a Legacy_Theme_Id
 *  to its Canonical_Theme_Id when present; every other field, including imageId (new and optional,
 *  so absent in v2 data), is left untouched. */
export function migrateThemeIdToCanonical(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  const obj = raw as Record<string, unknown>
  const sf = obj.storefront
  if (typeof sf !== 'object' || sf === null) return { ...obj, schemaVersion: 3 }
  const themeId = (sf as Record<string, unknown>).themeId
  const mapped = typeof themeId === 'string' && Object.hasOwn(LEGACY_THEME_MAP, themeId) ? LEGACY_THEME_MAP[themeId] : themeId
  return { ...obj, schemaVersion: 3, storefront: { ...sf, themeId: mapped } }
}
const MIGRATIONS: Record<number, (raw: unknown) => unknown> = { 1: migrateStorefrontAdd, 2: migrateThemeIdToCanonical }
```

This follows the exact chaining pattern already in `src/schema/migrations.ts:1-33` (`MIGRATIONS[fromVersion]` applied in a `while` loop, `StackSchema.parse` always run afterward by the caller). A v1 stack (no `storefront`) migrates through v2 unchanged and then through v3 unchanged, since `migrateThemeIdToCanonical` is a no-op when `storefront` is absent (Requirement 6.9). `LEGACY_THEME_MAP` is imported from `themes.ts` so the migration and the runtime resolver share one source of truth for the three legacy ids.

### 6. AI theme selection and sanitising

`infra/promptFormat.ts`'s static prompt text is extended with the five Canonical_Theme_Ids and a one-line description of each business type they suit (Requirement 8.1), and its "themeId is one of..." line (currently line 151, listing `default`/`warm`/`dark`) is updated to list the five canonical ids instead, so new creations request one of them (Requirement 8.2). `src/ai/sanitize.ts`'s `fixStorefront` gains a `themeId` fix-up alongside its existing `whatsapp`/`currency` fixes:

```ts
// src/ai/sanitize.ts addition
function fixThemeId(themeId: string): CanonicalThemeId {
  return resolveCanonicalThemeId(themeId)   // any AI string -> one of the 5 ids, never thrown (REQ-8.4, 8.5, 8.10)
}
```

Because `fixStorefront` already runs on every `storefront`/`previous`/`inverse.storefront` occurrence in both `sanitizeCreatedStack` and `sanitizePatches` (`src/ai/sanitize.ts:70-125`), reusing `resolveCanonicalThemeId` here — the same total function used by the client and the schema migration — means Requirement 8.6 (Undo restores the previous `themeId` exactly) falls out for free: the inverse patch's `previous.themeId` is sanitised with the same deterministic function as the forward patch's `themeId`, so applying then undoing returns the original resolved id.

`fixStorefront` also gains the `imageId`-preservation rule (Requirement 8.8): for each product in the AI's `storefront.products` whose `id` matches a product `id` in `ctx.stack?.storefront?.products` (create flow: no existing stack, so this is a no-op; edit flow: `ctx.stack` is the current stack), the sanitiser overwrites `imageId` with the existing product's `imageId` (or deletes the key if the existing product had none), regardless of what the AI returned. `infra/promptFormat.ts` already instructs the AI to never invent values it shouldn't (the existing `whatsapp`/currency rules at lines 152-154); a parallel instruction is added there telling the AI it never receives or returns `imageId` (Requirement 8.7 is additionally enforced structurally: the `Storefront`/`Product` object serialized into the AI request in `infra/promptFormat.ts` is built from a shape that never includes `imageId`, matching how it already never includes records).

`src/ai/messages.ts`'s confirmation-message builder (used for `setStorefront` patches, per the existing `addedShop`-notice pattern at line 43) gains a branch: when a patch's `themeId` differs from `previous.themeId`, the confirmation names the new theme via `THEME_REGISTRY[id].displayName` (Requirement 8.9).

### 7. Publisher and photo upload

```ts
// src/storefront/publisher.ts additions
export interface PhotoInUse { imageId: string; productId: string }
/** Products in the storefront's product list hold a Photo_In_Use, available or not (REQ-11.5). */
export function photosInUse(storefront: Storefront): PhotoInUse[]
export interface PublishSummary {
  // ...existing fields...
  photosInUsePreview: { imageId: string; productName: string }[]   // thumbnails for REQ-11.1
  photoNotice: string   // REQ-11.2 fixed string
}
export async function uploadPhotosInUse(
  db: PocketStacksDB, slug: string, ownerToken: string, storefront: Storefront,
  alreadyUploaded: ReadonlySet<string>,   // imageIds uploaded under the current publication record
): Promise<{ uploadedImageIds: string[]; failedCount: number }>
```

`uploadPhotosInUse` computes `toUpload = photosInUse(storefront).filter(p => !alreadyUploaded.has(p.imageId))` — this is exactly the upload-set property's definition (Requirement 11.14) — reads each `ImageRow` via `getImage`, skips (does not fail) any whose `imageId` has no row (Requirement 11.11), and sends the remaining blobs through a small fixed-concurrency pool (`Promise.all` over batches of at most 3 in-flight requests, Requirement 11.13) to the new `PUT /storefronts/:slug/images/:imageId` endpoint with `Content-Type` set to the blob's own `mimeType` (Requirement 11.6) and `Authorization: Bearer <ownerToken>` (reusing `createHttpTransport`'s existing header convention). `confirmPublish`/`confirmUpdate` in `publisher.ts` are extended: `confirmPublish` calls `uploadPhotosInUse` with an empty `alreadyUploaded` set after a successful `publish()` call and before resolving (Requirement 11.4); `confirmUpdate` reads the previously-uploaded id set from an extended `PublicationRow` (`uploadedImageIds: string[]`, stored in the existing `publications` Dexie table per Requirement 11.12 — not in the Stack), calls `uploadPhotosInUse` with that set, and after a successful `updateStorefront` call, deletes (via the new `DELETE` route) every id present in the old `uploadedImageIds` set but absent from the new `photosInUse` set (Requirement 11.8). A failed individual upload is caught per-item (not aborting the batch), counted into `failedCount`, and surfaced by `PublishSheet.tsx` as "N photos could not be sent" with a "Try again" action that re-runs `uploadPhotosInUse` with the now-updated `alreadyUploaded` set (Requirement 11.9). A `401` response from any upload call throws the existing `UnauthorizedError` from `storefrontClient.ts`, which `PublishSheet.tsx` already renders as "needs to be published again" for the storefront-update case (Requirement 11.10) — this design reuses that catch block rather than adding a new one.

`PublicationRow`/`PublicationSchema` in `src/storefront/publicationStore.ts` gain the optional `uploadedImageIds?: string[]` field; `BackupFileSchema`'s `PublicationSchema.optional()` reference picks this up automatically (no backup-schema change needed beyond the one already there).

### 8. Storefront_API image endpoints

```ts
// src/storefront/server/images.ts (shared by infra/storefrontHandler.ts and src/storefront/localDevApi.ts)
export interface ImageServiceDeps { adapter: OrderStoreAdapter; now: () => Date; rateLimiter: { ... } }
export async function putImage(deps, slug: string, imageId: string, ownerToken: string | undefined, contentType: string, bytes: Uint8Array, clientIp: string): Promise<ServiceResult>
export async function deleteImage(deps, slug: string, imageId: string, ownerToken: string | undefined, clientIp: string): Promise<ServiceResult>
export async function getImage(deps, slug: string, imageId: string, ifNoneMatch: string | undefined): Promise<ServiceResult>  // binary-aware result
```

`putImage` validates, in order: `SlugSchema`/`ImageIdSchema` on the path params (Requirement 12.5); rate limit via two `withinLimit` calls reusing the `service.ts` mechanism with the new `DEFAULT_IMAGE_IP_LIMIT`/`DEFAULT_IMAGE_SHOP_LIMIT` (Requirement 12.14, checked before body validation so an abusive client is rejected cheaply); body byte length against `MAX_PHOTO_BYTES` on the raw bytes, before any further parsing (Requirements 12.8, 12.9); `contentType` against `PHOTO_MIME_TYPES` (Requirement 12.6); `matchesMagicBytes(bytes, contentType)` (Requirement 12.7, 12.10); owner-token `authorize` using the existing constant-time `verifyToken` (Requirement 12.2-12.3); and the 50-photo-per-shop cap by counting existing `Image_Item`s for the slug before an insert that would be the 51st (Requirement 12.11). Only once every check passes does it call `adapter.putImageItem`, writing one `Image_Item` with `{ bytes, mimeType, byteSize, createdAt }` (Requirement 12.12); a repeated `PUT` of the same `(slug, imageId)` by the same (re-verified) owner overwrites the item (Requirement 12.13). `deleteImage` returns success whether or not the item existed (Requirement 12.15). `getImage` needs no token (Requirement 13.1), sets `Cache-Control: public, max-age=86400` and an `ETag` (SHA-256 of the bytes, hex) on success (Requirement 13.2), returns `304` with no body when `If-None-Match` equals the stored `ETag` (Requirement 13.3), sets `X-Content-Type-Options: nosniff` and `Content-Disposition: inline` (Requirement 13.4), and returns `404` with `Cache-Control: no-store` when the slug, image, or shop-closed state says there is nothing to serve, including every read while the shop is closed (Requirements 13.5, 13.6).

`OrderStoreAdapter` (`src/storefront/server/adapter.ts`) gains three methods implemented identically in shape by `DdbAdapter` and the existing `LocalStorageAdapter`/`Memory_Adapter`, sharing one contract test suite (the same pattern `src/storefront/server/*.property.test.ts` already uses for orders):

```ts
// adapter.ts additions
putImageItem(slug: string, imageId: string, item: { bytes: Uint8Array; mimeType: string; byteSize: number; createdAt: string }): Promise<void>
getImageItem(slug: string, imageId: string): Promise<{ bytes: Uint8Array; mimeType: string; byteSize: number; createdAt: string } | undefined>
deleteImageItem(slug: string, imageId: string): Promise<void>
countImageItems(slug: string): Promise<number>
deleteAllImageItems(slug: string): Promise<void>   // called on unpublish (REQ-13.7)
```

`DdbAdapter` stores each `Image_Item` under `sk = IMAGE#${imageId}` beside the existing `META`/`ORDER#`/`IDEMP#` rows in the same `OrderStoreTable`, with the bytes as a DynamoDB `Binary` attribute — no new table, no S3, matching Requirement 13.13 ("only Image_Items of published Storefronts" in addition to the existing item kinds). Unpublish (`service.ts`'s existing `unpublish` function) is extended to call `deleteAllImageItems` after marking the shop closed; if that delete throws, `unpublish` returns an error response (not success) so the Publisher can retry, while the shop is still marked closed and serves no photos regardless (Requirement 13.9 — closed-state check in `getImage` is independent of whether the delete succeeded, so "stop serving" and "delete the bytes" fail independently and safely). `deleteAllImageItems` tolerates zero items (Requirement 13.8).

`infra/storefrontHandler.ts`'s route table gains three entries (`PUT`/`DELETE`/`GET /storefronts/:slug/images/:imageId`), reusing the existing `/{proxy+}` catch-all (Requirement 14.9, no new Lambda) and the existing `rawBodyOf` base64-decoding path for binary `PUT` bodies and a new base64-encoding step on the `GET` response body (`isBase64Encoded: true`, Requirement 14.12). `infra/template.yaml`'s `StorefrontFunction` IAM policy statement gains `dynamodb:DeleteItem` (needed for `deleteImageItem`/`deleteAllImageItems`; `GetItem`/`PutItem`/`Query` already cover the rest), still scoped to `!GetAtt OrderStoreTable.Arn` only (Requirement 14.10). CORS in `template.yaml` already allows `PUT`/`DELETE`/`X-Owner-Token` (Requirement 14.11 is already satisfied by the existing `CorsConfiguration` block, confirmed by inspection, not changed). Logging in the new routes reuses the existing `log(route, statusCode, { error, count })` helper verbatim (Requirement 12.16).

`src/storefront/localDevApi.ts`'s `LocalStorageAdapter` implements the same four `Image_Item` methods against its single `localStorage` JSON document (storing each blob's bytes as base64, Requirement 14.6), and `routeRequest` gains matching route branches calling `putImage`/`deleteImage`/`getImage` from `src/storefront/server/images.ts` — the same shared module the Lambda uses — so the dev and prod paths cannot drift (Requirement 14.5). A `localStorage.setItem` quota error is caught and turned into the same `limit error` response shape `putImage` already returns for the 50-photo cap (Requirement 14.7).

### 9. Customer_Page photo rendering

`CustomerPage.tsx`'s product card renderer adds: when `product.imageId` is set, an `<img>` with `src` built from `${getApiBaseUrl()}/storefronts/${slug}/images/${product.imageId}` (or, in local-dev mode, a `blob:`/`data:` URL resolved from the Local_Dev_API, Requirement 14.8), explicit `width`/`height` attributes equal to the theme's card image box size (so layout does not shift before the image loads), `loading="lazy"`, `alt={product.name}` (Requirement 5.11), and an `onError` handler that swaps in the emoji/placeholder rendering path used today when `imageId` is absent (Requirements 9.14, 10.14, 13.12). `ThemePreview.tsx` reuses the identical card component so the SHOP owner's preview and the public page never diverge in how a photo is addressed or falls back.

### 10. Bottom bar and More menu

```ts
// src/ui/BottomBar.tsx
export function BottomBar(props: {
  onHome: () => void; buildMode: boolean; onToggleBuildMode: () => void
  onShop: () => void; hasStorefront: boolean; newOrderCount: number; onOrders: () => void
  moreActions: { history: () => void; share: () => void; orderForm: () => void; import: () => void; publish?: () => void }
}): JSX.Element
```

`BottomBar` renders up to five fixed buttons (`Home`, `Edit`, `Shop`, `Orders` when `hasStorefront`, `More` — Requirement 16.2) as a `position: fixed; bottom: 0` row using the existing Classic_Style button styling (`retro-btn` class, already 44px per `ToolButton` in `App.tsx`), padded by `env(safe-area-inset-bottom)` (Requirement 16.6). Tapping `More` opens a `role="menu"` panel positioned just above the bar listing History/Share/Order form/Import/Publish-when-applicable (Requirement 16.3), toggling `aria-expanded` on the trigger button (Requirement 16.7); the panel closes on outside click, `Escape`, or item activation, returning focus to the `More` button (Requirement 16.8), and every item keeps a 44px target and is keyboard-reachable via standard tab/Enter (Requirement 16.9). When `Orders` is on the bar, a numeric badge shows `newOrderCount` while `>0` (Requirement 16.10); when the storefront is absent and `Orders` is therefore not shown, this case cannot occur (there is no "Orders" to badge in that state, and no `More`-dot requirement applies, since Requirement 16.11's premise — Orders not on the bar while a storefront exists with new orders — only arises if a future design ever drops Orders from the bar; `hasStorefront` is the only gate implemented here, consistent with Requirement 16.2's "when the Stack has a Storefront" condition already making the two conditions coincide). `Edit` shows a selected visual state while `buildMode` is true (Requirement 16.12). `App.tsx`'s `StackScreen` replaces its `bar` flex row and five/six `ToolButton`s with one `<BottomBar>`, keeps the `Chat_Drawer` (the existing hidden/shown `ChatEditor` wrapper) positioned via a CSS rule placing it above the bar's height (Requirement 16.13), and hides it whenever any sheet (`shopOpen`, `publishing`, `history`, `importing`, `ordersOpen`) is open, matching the existing `sheetOpen` boolean already computed in `App.tsx` for the "hidden, not unmounted" chat wrapper (Requirement 16.14). `prefers-reduced-motion: reduce` disables the More menu's open/close transition via the same CSS media query pattern already used elsewhere (Requirement 16.16). The Home_Screen's existing action row (backup/restore buttons) is checked for the same 44px/320px rules but is not restructured into a bottom bar (Requirement 16.17 only requires it to already meet those constraints).

---

## Data Models

```mermaid
erDiagram
  STACK_ROW ||--o| STOREFRONT : "stack.storefront?"
  STOREFRONT ||--o{ PRODUCT : products
  PRODUCT ||--o| IMAGE_ROW : "imageId?"
  STACK_ROW ||--o| PUBLICATION_ROW : "by stackId"
  PUBLICATION_ROW }o--o{ IMAGE_ITEM : "uploadedImageIds"
  IMAGE_ROW {
    string id "Image_Id, base64url 22-64 chars"
    string stackId
    blob blob
    string mimeType
    int width
    int height
    int byteSize
    string createdAt
  }
  PRODUCT {
    string id
    string name
    string description
    int priceMinorUnits
    string category
    string emoji
    bool available
    string imageId "optional, FK to IMAGE_ROW.id"
  }
  STOREFRONT {
    string shopName
    string tagline
    string themeId "opaque string, canonical/legacy/unknown"
    string currency
    string whatsapp
  }
  PUBLICATION_ROW {
    string stackId
    string slug
    string ownerToken
    string publishedAt
    array uploadedImageIds "optional, new"
  }
  IMAGE_ITEM {
    string slug "partition, server-side"
    string imageId
    bytes bytes
    string mimeType
    int byteSize
    string createdAt
  }
```

- **`IMAGE_ROW`** (new Dexie table `images`, version 3): the device-local photo store. Never embedded in `Stack` JSON (Requirement 10.1); kept alive while referenced by the current stack or any `stackVersions` patch/inverse (Requirement 10.6), garbage-collected otherwise (Requirement 10.7), deleted en masse when its stack is deleted (Requirement 10.8).
- **`PRODUCT.imageId`** (new optional field on the existing `ProductSchema`): the only link between a Product and a photo; absence means "use emoji" everywhere (Requirement 9.14).
- **`PUBLICATION_ROW.uploadedImageIds`** (new optional field on the existing `publications` table/schema): the device's memory of which photos are already on the server for this publication, used to compute the upload-set diff on update (Requirement 11.12) and excluded from the Stack/share/fork paths exactly like the rest of `PublicationRow` already is (Requirement 10.13, 13-... — `stripPublishState` in `publicationStore.ts` already strips all publish-state keys from any stack copy, and this field lives in `PublicationRow`, never in `Stack`, so it is automatically excluded).
- **`IMAGE_ITEM`** (new server-side item kind in the existing single `OrderStoreTable`, keyed `pk = SHOP#<slug>`, `sk = IMAGE#<imageId>`): the only place a photo's bytes exist in the cloud; deleted entirely on unpublish (Requirement 13.7) and never contains any field tying it to the owner's device beyond the slug it belongs to.
- **Backup_File** (existing `BackupFileSchema` in `src/data/backup.ts`): gains an `images?: ImageRowSchema[]` array (base64-encoded blob bytes) alongside its existing optional `publications` array, populated only with rows referenced by the backup's included stacks (Requirement 10.9), validated on restore with Zod plus the size/magic-byte checks from `src/photos/magicBytes.ts` before any row is written, the whole file rejected if one row fails (Requirement 10.10), and treated as absent (no error) for backups made before this feature (Requirement 10.11).

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Theme resolution is total

*For any* string `themeId` (including the empty string, unicode, very long strings, and inherited object keys such as `__proto__`, `constructor` and `toString`), `resolveCanonicalThemeId(themeId)` returns one of the five Canonical_Theme_Ids, and for each of the three Legacy_Theme_Ids it returns exactly the mapped id stated in Requirement 6.1 (`default`→`modern`, `warm`→`cafe`, `dark`→`dark`).

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

### Property 2: Example-chip send is a no-op fill

*For any* chip text (one of the shipped Example_Chips) and *for any* prior Build_Box content, tapping that chip sets the Build_Box content to exactly the chip text, moves focus to the Build_Box, and triggers no call to the AI_Builder send function.

**Validates: Requirements 1.7**

### Property 3: Build_Box send-button enablement matches non-blank content

*For any* string typed into the Build_Box, the send button is disabled if and only if the string is empty or contains only whitespace characters.

**Validates: Requirements 1.18**

### Property 4: Gallery open is idempotent

*For any* one Gallery business and *for any* number of taps N from 1 to 10 on it, after all N taps the `stacks` table holds exactly one row for that business and the `images` table holds no row attributed to it (Gallery Starter_Stacks ship with no `imageId`).

**Validates: Requirements 3.8, 3.9, 3.10**

### Property 5: Theme content invariance

*For any* valid Storefront and *for each* of the five Themes, rendering the Customer_Page with that Storefront under that Theme produces the same extracted text content, the same ordered set of Products, the same prices, and the same set of interactive controls, independent of which Theme is applied.

**Validates: Requirements 4.16**

### Property 6: Schema migration preserves data apart from themeId and schemaVersion

*For any* valid Stack of an older `schemaVersion` (generated with an arbitrary `storefront.themeId`, including a Legacy_Theme_Id, a Canonical_Theme_Id, or an arbitrary string, and including stacks with no `storefront`), migrating with `migrate` and then validating with `StackSchema.parse` produces a valid Stack whose data is identical to the original except `schemaVersion` (now `CURRENT_SCHEMA_VERSION`) and, when a `storefront` is present, `storefront.themeId` (now `resolveCanonicalThemeId` applied only when the original was a Legacy_Theme_Id, otherwise unchanged).

**Validates: Requirements 6.8, 6.9, 6.10**

### Property 7: AI theme sanitising always yields a canonical id, and theme-only edits round-trip under Undo

*For any* string the AI returns as a Storefront's `themeId` (arbitrary strings, Legacy_Theme_Ids, Canonical_Theme_Ids, and malformed values), the sanitised output `themeId` is one of the five Canonical_Theme_Ids. *For any* two theme ids A and B, sanitising a `setStorefront` patch that changes `themeId` from A to B and then sanitising and applying its inverse restores `themeId` to `resolveCanonicalThemeId(A)` exactly.

**Validates: Requirements 8.3, 8.4, 8.5, 8.6, 8.10**

### Property 8: AI output never overrides an existing product's imageId

*For any* current Stack with a Storefront whose products carry a mix of present and absent `imageId` values, and *for any* AI-returned product list that reuses some of the same product `id`s while inventing, omitting, or changing their `imageId`, the sanitised output assigns each surviving product `id` exactly the `imageId` (or its absence) it had before the AI response, never a value the AI invented.

**Validates: Requirements 8.8**

### Property 9: Photo pipeline output invariant

*For any* decodable raster picture of up to `MAX_SOURCE_BYTES`, `processPicture` either succeeds with a `Blob` whose longest side is at most 600 pixels, whose byte size is at most 40,960 bytes, whose MIME type is `image/webp` or `image/jpeg`, and whose first bytes match the Magic_Bytes of that MIME type, and which carries no EXIF/XMP/IPTC/ICC/GPS/thumbnail segment; or it fails with `could_not_fit` only when no quality/size combination down to `MIN_SIDE_PX` reaches the byte limit.

**Validates: Requirements 9.4, 9.7, 9.8, 9.9, 9.17**

### Property 10: Photo pipeline rejects invalid or oversized sources before decoding

*For any* byte content that is not a decodable image, `processPicture` returns `not_an_image` and stores nothing; *for any* file larger than `MAX_SOURCE_BYTES`, it returns `too_large_source` and stores nothing without attempting to decode.

**Validates: Requirements 9.10, 9.11**

### Property 11: Product imageId schema accept/reject boundary

*For any* string, the `Product.imageId` schema accepts it if and only if it is 22 to 64 characters long and composed only of characters from `A-Z a-z 0-9 _ -`; in particular, every URL, every `data:` string, and every string containing a character outside that set is rejected.

**Validates: Requirements 10.3, 10.4**

### Property 12: Image_Row lifetime matches reachability from saved versions

*For any* sequence of patch applications, Undo and redo operations on one Stack that add, change or remove a product's `imageId`, an `Image_Row` exists after the sequence if and only if its `Image_Id` is referenced by the stack's current version or by some `stackVersions` row's `patch` or `inversePatch`.

**Validates: Requirements 10.6, 10.7**

### Property 13: Backup round trip for Image_Rows

*For any* valid set of `Image_Row`s attached to a Stack included in a backup, exporting a Backup_File and then restoring it produces `Image_Row`s equal to the originals (same `id`, `stackId`, `mimeType`, `width`, `height`, `byteSize`, `createdAt`, and byte-equal blob content).

**Validates: Requirements 10.12**

### Property 14: Backup restore rejects a file with any malformed Image_Row

*For any* set of `Image_Row`-shaped entries in a Backup_File where at least one entry fails Zod validation, exceeds `MAX_PHOTO_BYTES`, or has bytes that do not match its declared `mimeType`'s Magic_Bytes, restoring the file throws and leaves every Dexie table (including `images`) unchanged.

**Validates: Requirements 10.10**

### Property 15: Share links, order forms and forks exclude every imageId and photo

*For any* Stack whose Storefront products carry `imageId` values, the payload produced for a Share_Link, an order-form link, or a Forked_Stack contains no `imageId` field on any product and no photo bytes anywhere in the payload.

**Validates: Requirements 10.13**

### Property 16: Upload set equals referenced-minus-already-uploaded

*For any* Storefront and *for any* set of previously-uploaded Image_Ids (`alreadyUploaded`), the set of Image_Ids `uploadPhotosInUse` sends to the server equals the set of `imageId`s referenced by the Storefront's products (whether or not each referenced product is `available`) that have a corresponding `Image_Row`, minus the ids already in `alreadyUploaded`; and after a successful update, the set of ids deleted from the server equals the ids in the old `alreadyUploaded` set that are no longer referenced by the new Storefront.

**Validates: Requirements 11.4, 11.5, 11.7, 11.8, 11.11, 11.14**

### Property 17: Upload concurrency bound

*For any* number of pending photo uploads from 0 to 50, the number of concurrently in-flight `PUT` requests issued by `uploadPhotosInUse` never exceeds 3 at any instant.

**Validates: Requirements 11.13**

### Property 18: Wrong Owner_Token always rejects an Image_Endpoint write

*For any* token string other than the one issued for a given shop (including empty, truncated, extended, and same-length-different-bytes tokens), a `PUT` or `DELETE` to that shop's Image_Endpoint with that token is rejected with an unauthorized response, and no `Image_Item` is written or removed as a side effect of the attempt.

**Validates: Requirements 12.2, 12.3, 12.4**

### Property 19: Magic-byte, content-type and size gating on image storage

*For any* byte string and *for any* declared `Content-Type` of `image/webp` or `image/jpeg`, `putImage` stores an `Image_Item` if and only if the byte string's length is at least 1 and at most 40,960 bytes and its first bytes match the Magic_Bytes of the declared type; *for any* declared `Content-Type` outside `{image/webp, image/jpeg}`, no `Image_Item` is stored regardless of byte content.

**Validates: Requirements 12.6, 12.7, 12.8, 12.9, 12.10, 12.19**

### Property 20: 50-photo-per-shop cap is exact

*For any* shop already holding exactly 50 `Image_Item`s, a `PUT` of a new (51st) `Image_Id` is rejected with a limit error and stores nothing; *for any* shop holding fewer than 50, a valid `PUT` of a new `Image_Id` succeeds.

**Validates: Requirements 12.11**

### Property 21: Image rate limiting threshold

*For any* number of write attempts N against one (client IP, shop) pair within one rate-limit window, exactly `min(N, limit.max)` attempts succeed past the rate-limit check and every attempt beyond `limit.max` is rejected with a rate-limit error, for both the per-IP limit (30/600s) and the per-shop limit (60/600s).

**Validates: Requirements 12.14**

### Property 22: Unpublished or missing photos are never readable

*For any* Image_Id (existing or not) of a Storefront that is unpublished (closed or never published), `getImage` returns `404` with `Cache-Control: no-store`.

**Validates: Requirements 13.5, 13.6**

### Property 23: Unpublish deletes every Image_Item and is safe to repeat

*For any* number N of photos uploaded to a shop, unpublishing that shop leaves zero readable `Image_Item`s for it, and calling the delete step again (simulating a retry) still reports success with zero remaining items.

**Validates: Requirements 13.7, 13.8**

### Property 24: Upload round trip

*For any* accepted photo byte content and declared MIME type, reading that `Image_Id` back immediately after a successful `putImage` returns byte-identical content and an equal `Content-Type`.

**Validates: Requirements 13.15**

### Property 25: Photo-absence fallback is universal

*For any* Product with no `imageId`, or with an `imageId` that has no corresponding `Image_Row` (or whose photo fails to load on the Customer_Page), every rendering surface (Customer_Page, Theme_Preview, SHOP_Editor) shows that Product's emoji, or a neutral placeholder when the emoji is itself empty, and raises no visible error to the owner or the customer.

**Validates: Requirements 9.14, 10.14, 13.12**

---

## Error Handling

- **Photo pipeline failures** (`not_an_image`, `too_large_source`, `could_not_fit`) are returned as typed results, never thrown across the pipeline/UI boundary; `PhotoField.tsx` maps each to one short, specific message and leaves the product's existing `imageId` (if any) untouched, matching the "store nothing" language in Requirements 9.8, 9.10 and 9.11.
- **IndexedDB write failures** (quota exceeded, on `saveImage`/`garbageCollectUnreferencedImages`) are caught at the call site, leave the previous Product/draft state in place, and surface the existing project convention of a short notice string (the same pattern `App.tsx`'s `setNotice` already uses for `share`/`shareOrderForm` failures) — Requirement 10.15.
- **Backup restore validation failure** (any `Image_Row` failing Zod, size, or Magic_Bytes checks) throws before the single `database.transaction(...)` in `importBackup` runs, so the whole restore — not just the images table — is left untouched, following the existing "parse and validate before touching the DB" comment already in `src/data/backup.ts`.
- **Image_Endpoint request errors**: validation failures (`SlugSchema`/`ImageIdSchema`, content-type, magic-bytes, size, 50-cap) return `400`-class `ErrorResponseSchema` bodies with a stable `error` code and no field values, matching the existing `ErrorResponseSchema` contract and `validateOutgoing` check already applied to every Lambda response in `infra/storefrontHandler.ts`. Owner-token failures return a generic `401` identical in shape whether the shop or the token is the problem (Requirement 12.3), reusing the existing `authorize` helper's behavior. Rate-limit failures return `429` with `error: 'rate_limited'`, matching the existing pattern used for publish and order-create limits in `service.ts`.
- **Upload failures during publish/update**: a per-item failure does not abort the batch or unpublish the shop; `PublishSheet.tsx` reports a count and offers retry (Requirement 11.9). A `401` specifically (stale/rotated token) stops the whole upload batch immediately and reuses the existing `UnauthorizedError` → "needs to be published again" message path already present for `confirmUpdate` failures (Requirement 11.10).
- **Unpublish image-delete failure**: `unpublish` returns an error (not success) in this case so the owner sees a retry path, while the shop stays `closed` and `getImage` keeps returning `404` for it regardless of whether the underlying delete succeeded (Requirement 13.9) — "stopped serving" and "bytes deleted" are independent guarantees, and the stronger one (stopped serving) is never weakened by a failure of the weaker one (bytes deleted).
- **Migration failure**: as today, a migration step that throws aborts `loadStack` entirely rather than saving a partially migrated Stack; this feature's `migrateThemeIdToCanonical` only reads/writes plain string/object fields and does not throw for any shape already guarded by the existing `typeof`/`Array.isArray` checks, so no new failure mode is introduced into that path.

---

## Testing Strategy

**Unit and example-based tests** (Vitest), covering the fixed scenarios identified in the acceptance-criteria prework that are not universal properties — these follow the existing per-module `*.test.ts` convention (e.g. `src/storefront/pureModules.test.ts`, `src/storefront/sourceScans.test.ts`):

- Landing page: headline/h1 text, Build_Box labeling, mic button present/absent under a mocked Speech API, Example_Chip count and per-chip length, three-step section content, privacy note word count and "no account" statement, offline badge replacing AI errors, no network call on mount (mock `fetch`/`XMLHttpRequest` and assert zero calls), `prefers-reduced-motion` disabling animation, Share_Link/order-form precedence over the Landing_Page.
- Returning-flag transitions: each of the five triggering actions (open Gallery business, build an app, add a shared Stack, restore a backup, tap "See my apps") sets the flag; `deviceLooksUsed` heuristic against each category of existing data; flag state survives backup restore.
- Gallery: exactly four entries with required fields; each Starter_Stack validated by `StackSchema` in a loop (one assertion per business, not generated); product count 4-12, Canonical_Theme_Id, `INR` currency, empty `whatsapp`, no `imageId`; install failure shows a message and keeps the Landing_Page open.
- Theme_Registry exhaustive checks (iterating the fixed 5-entry map, not generated input): five ids and display names; every var-name present on every theme; at least one `grid` and one `list` layout; at least three distinct `headerStyle` values; five distinct primary colors; Classic Theme's literal values match `retro-style.md`; every WCAG AA contrast pair (Requirement 5.1-5.3, run once per theme, exhaustive per the precedent in the correctness-properties list item 2); 320px no-horizontal-scroll per theme; grid shows ≥2 cards/row at 360px, list shows one-per-row-with-photo-beside-text; font files loaded only for the resolved theme (snapshot of the dynamic-import call).
- Theme_Picker/Preview: five rendered options with swatches, radiogroup semantics and keyboard operation, 44px targets, redraw timing <200ms with no network call (mock timer + mock fetch), preview reuses Customer_Page sub-components, CSS variables scoped to the preview container only, fits 320px with internal scroll, legacy-id-shows-mapped-selection, one patch+one Undo step on Save, unsaved-close keeps prior `themeId`, post-publish-update notice text.
- AI integration: prompt text lists the five ids with one-liners; confirmation message names the new theme for each of the five ids (exhaustive); payload sent to the AI route contains no `imageId`/photo/records (source/payload scan, same style as `sourceScans.test.ts`).
- Photo UI: Take/Choose controls present at 44px and trigger no network call; thumbnail and Remove-photo control appear after success and Remove clears the draft `imageId`; saving/publishing works with no photo on any product; shared size constants imported identically by `src/photos/constants.ts` consumers and the server image module (static import-graph check).
- Image_Row lifecycle: new Dexie version upgrade leaves existing tables' data unchanged (upgrade test against a pre-populated v2 database); deleting a Stack deletes its `Image_Row`s; restoring a pre-feature backup (no `images` field) succeeds with zero `images` rows and no error.
- Publisher/Storefront_API: publish summary lists photo count and thumbnails with the fixed notice text; no photo request before confirmation; `Content-Type` on an upload matches the blob's MIME; `uploadedImageIds` lives in `publications`, never in the Stack; republish after unpublish re-uploads every Photo_In_Use; endpoint route table has exactly the three new routes on the existing proxy path; path-param validation (`SlugSchema`/`ImageIdSchema`) runs before any storage access; body size is checked on raw bytes before JSON/other parsing; repeated `PUT` of the same id replaces the item; `DELETE` of a missing id still returns success; logs for image routes contain only route/status/error/count fields (scan of the `log()` call sites); `Memory_Adapter`/`Dynamo_Adapter` pass one shared contract-test suite for the four new adapter methods (extending the existing adapter contract-test pattern).
- Public GET route: cache headers, ETag presence, `304` on matching `If-None-Match`, `nosniff`/`inline` headers, `404` shape for missing slug/image, public storefront response carries `imageId` but never raw photo bytes, other routes keep `Cache-Control: no-store`.
- CSP: `buildCsp` with and without a configured Storefront_API URL produces the expected `img-src`/`connect-src`, extending the existing `vite.config.ts` CSP test.
- Local-dev parity: `Local_Dev_API` image routes run through the same shared `src/storefront/server/images.ts` module as the Lambda (structural check: both call sites import the same functions); `localStorage` persistence survives a simulated reload and is observed across a mocked second `BroadcastChannel` tab; a mocked quota-exceeded write returns the limit-error shape and leaves prior state; Customer_Page in local-dev mode renders a `blob:`/`data:` image `src`.
- SAM template: `template.yaml` is inspected (not executed) for the new IAM action, the unchanged resource scope, the unchanged CORS allow-list, and the reused proxy route — a snapshot-style check appropriate for IaC, not a property test, per the PBT-applicability assessment above.
- Bottom_Bar/More_Menu: button set and order; 44px targets; 320px no-wrap/no-scroll fit; safe-area padding present; `aria-expanded` toggles on open/close; closing on outside-click, `Escape`, and item-activation each individually, with focus returned to the trigger; new-order badge shown only while count > 0; Edit button selected state while `buildMode` is true; Chat_Drawer position above the bar and hidden while any sheet is open; reduced-motion disables the open/close transition; Home_Screen action row meets the 44px/320px rules.
- Assets/credits/steering/naming: `CREDITS.md` lists each new Theme font under its own row (test fails if a font family used in `themes.ts` has no matching row); extended source-scan test (building on `sourceScans.test.ts`) covers no external image/font/script origin anywhere in `src/`, `public/`, built CSS/HTML except the allowed `wa.me` link and the configured API URLs; a dedicated scan test built from name fragments (so the test file itself never contains the retired product name) asserts that name does not appear anywhere in the repository outside `node_modules`, `dist` and `.git`; `.kiro/steering/*.md` content updates are checked by presence-of-required-phrase assertions where practical, otherwise reviewed manually as documentation changes; `.gitignore` does not list `.kiro` (extends the existing repo-rules-check hook's intent as a test).

**Property-based tests** (Vitest + fast-check, minimum 100 iterations each, each tagged `Feature: landing-themes-photos, Property N: <property text>` and implemented as exactly one property test per property below):

1. Property 1 (Theme resolution total) — `fc.string()` plus a hand-picked set of adversarial strings (`__proto__`, `constructor`, `toString`, `hasOwnProperty`, `''`, very long strings) unioned via `fc.oneof`.
2. Property 2 (Example-chip no-op fill) — `fc.constantFrom(...EXAMPLE_CHIPS)` for the chip and `fc.string()` for prior content.
3. Property 3 (Send-button enablement) — `fc.oneof(fc.string(), fc.stringOf(fc.constantFrom(' ', '\t', '\n')))`.
4. Property 4 (Gallery idempotence) — `fc.constantFrom(...GALLERY)` and `fc.integer({min:1,max:10})`, using a fresh in-memory Dexie per run.
5. Property 5 (Theme content invariance) — an arbitrary-`Storefront` generator (reusing the existing `storefrontRoundTrip.property.test.ts` generator in `src/schema/`) crossed with `fc.constantFrom(...CANONICAL_THEME_IDS)`.
6. Property 6 (Migration) — an arbitrary-`Stack` generator at an older `schemaVersion`, parameterized over `storefront` presence/absence and `themeId` domain (`fc.oneof` of legacy ids, canonical ids, and `fc.string()`).
7. Property 7 (AI sanitising totality + round trip) — `fc.string()` for the AI's `themeId`; a pair `fc.tuple(fc.constantFrom(...CANONICAL_THEME_IDS), fc.constantFrom(...CANONICAL_THEME_IDS))` for the round-trip half.
8. Property 8 (imageId preservation) — generated product lists on both sides sharing a random subset of `id`s, with independently generated `imageId` presence/values on each side.
9. Property 9 (Photo pipeline output invariant) — generated synthetic raster images varying width/height/color-noise within a feasible range, run through a headless canvas (`node-canvas`/`happy-dom` or the project's existing browser-API test harness).
10. Property 10 (Pipeline rejects bad/oversized input) — `fc.uint8Array()` of non-image byte content, and generated byte lengths above `MAX_SOURCE_BYTES`.
11. Property 11 (imageId accept/reject boundary) — `fc.string()` crossed with a generator biased toward near-miss lengths/characters (21/22/64/65 chars, one disallowed character injected).
12. Property 12 (Image_Row lifetime) — generated sequences of patch/Undo/redo operations over a small product/imageId universe.
13. Property 13 (Backup round trip) — generated sets of valid `Image_Row`s (small random blobs, valid mime/magic-bytes).
14. Property 14 (Backup rejects malformed rows) — generated row sets with one row corrupted along a randomly chosen axis (bad schema field, oversized, mismatched magic bytes).
15. Property 15 (Share/fork exclude photos) — generated Stacks with random `imageId` assignments across products.
16. Property 16 (Upload-set) — generated Storefronts (products with/without `imageId`, with/without a backing `Image_Row`, `available` true/false) crossed with generated `alreadyUploaded` subsets.
17. Property 17 (Upload concurrency bound) — generated pending-upload counts 0-50 against a mocked transport that records concurrent in-flight calls.
18. Property 18 (Wrong-token rejection) — generated token strings excluding the one fixed issued token (filtered generator), including same-length byte mutations.
19. Property 19 (Magic-byte/type/size gating) — generated byte strings crossed with the two valid content-types and a size domain spanning 0, boundary (40960/40961), and larger values.
20. Property 20 (50-photo cap) — generated existing-item counts from 0 to 55.
21. Property 21 (Rate-limit threshold) — generated attempt counts N from 0 to 200 against both configured limits.
22. Property 22 (Unpublished/missing never readable) — generated `imageId` strings (existing and non-existing) against a generated closed-shop state.
23. Property 23 (Unpublish deletes all, repeatable) — generated photo counts 0-50.
24. Property 24 (Upload round trip) — generated valid photo byte blobs (small synthetic WebP/JPEG-shaped byte sequences with correct magic bytes) and the two valid MIME types.
25. Property 25 (Photo-absence fallback) — generated products with `imageId` absent, present-but-orphaned, or present-but-failing-to-load, crossed with empty/non-empty `emoji`.

**PBT applicability note**: the SAM template (`infra/template.yaml`) and the IAM/CORS/route wiring in Requirements 14.9-14.14 are Infrastructure as Code and UI-styling facts respectively; per the PBT-applicability assessment, these are covered by template inspection and example-based render/CSS checks, not property-based tests. The "suited to the described business" half of Requirement 8.2 depends on an external model's qualitative judgement and has no checkable ground truth, so it is left to manual/example review (a handful of representative business descriptions checked for a plausible theme) rather than a property.
