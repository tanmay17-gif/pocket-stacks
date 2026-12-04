# Design Document

## Overview

This feature makes the card-and-stack idea the visible interface. It adds no runtime dependency, no backend route, and no Content_Security_Policy change. Everything reuses existing code:

- **Landing_Stack** replaces the scrolling landing page. `src/landing/page/LandingPage.tsx` keeps its path and default export, so the lazy import and props in `src/App.tsx` stay as they are. It renders a new `src/landing/stack/` folder.
- **Flip_Controller** is one pure module in a new `src/flip/` folder. The Landing_Stack, the `stack` Composition and the Home_Deck all use it (Requirements 1, 6.3, 7).
- **`coverImageId`** is handled by extending every place that already handles a product `imageId`, using one shared key list (Requirement 4). `CURRENT_SCHEMA_VERSION` goes from 4 to 5 through a stamp-only migration (`src/schema/migrations.ts`, same pattern as the existing 3 to 4 step).
- **Drawn_Pattern** and **Dither_Function** are new pure modules, `src/art/drawnPattern.ts` and `src/photos/dither.ts`.
- **Compositions** are CSS plus one wrapper in `StorefrontView`. Every Layout_Id renders the same `ProductCard` list in the same DOM order. Only `data-layout` (already set by `ThemedRoot.tsx`) and CSS change, except `stack`, which adds an `inert` attribute and flip controls.
- **Home_Deck** is a new `src/ui/HomeDeck.tsx` inside `HomeDashboard.tsx`.

Time budget and cut line follow requirements.md. P1 and P2 ship; P5, then P4 theme by theme, then P3 drop first.

Findings from reading the repo that shape the design:

- `CURRENT_SCHEMA_VERSION` is 4 today (`src/schema/migrations.ts:26`). Tests compare against the constant, so they follow the bump.
- `MAX_IMAGES_PER_SHOP = 50` is a constant in `src/storefront/server/images.ts:24`. Raising it to 51 needs only that edit. The test at `images.property.test.ts:167` uses the constant, so only its title wording changes.
- `ThemedRoot.tsx` already writes `data-layout` and `data-header` from the Theme_Registry. `customerPage.css` has `grid` and `list` rules at lines 416-435. New layouts add rules there.
- `stripImageIds` exists twice: `src/photos/stripPhotos.ts` (used by `makeItMine.ts`) and `src/ai/requestShape.ts` (used by `src/ai/client.ts`). The shared key list in Requirement 4.12 is a new exported constant `IMAGE_KEYS = ['imageId', 'coverImageId']` in `src/photos/stripPhotos.ts`, imported by `requestShape.ts` and `makeItMine.ts`.

## Architecture

```mermaid
flowchart TD
    App[App.tsx unchanged API] --> LP[landing/page/LandingPage.tsx]
    LP --> LS[landing/stack/LandingStack]
    LS --> FC[flip/flipController + useFlip]
    LS --> Cards[Cards 1-7: BuildBox, SayDemo, ThemeDemo, Gallery, Story, Privacy, Credits]
    Cards --> SV[StorefrontView read-only]
    SV --> Comp[Composition via data-layout + CSS]
    SV --> Stk[stack layout: useFlip + inert]
    Stk --> FC
    SV --> Hero[ShopHero: cover > product photos > Drawn_Pattern]
    SV --> PC[ProductCard: photo > Drawn_Pattern]
    PC --> Dev[DevelopImage: dither.ts + one rAF loop]
    HD[ui/HomeDeck] --> FC
    Cover[coverImageId] --> Paths[IMAGE_KEYS list: strip, copy, AI, share, backup, GC, publish]
```

## Components and Interfaces

### Flip (`src/flip/`)

```ts
// flipController.ts, pure
export function flip(index: number, size: number, dir: 'next' | 'prev'): number // wraps; size >= 1
export function isFlipExempt(target: EventTarget | null): boolean // input, textarea, select, contenteditable, button, a, [role=slider|button|link|...]
export function swipeDirection(dx: number, dy: number): 'next' | 'prev' | null // |dx| >= 48 and |dx| > |dy|; dx<0 is next
// useFlip.ts: hook holding index, ArrowLeft/ArrowRight, pointer swipe, edge taps, live-region text "Card i of n", focus-to-heading
```

`flip` is the unit under Property 1. `size` of 0 returns 0.

### Landing_Stack (`src/landing/stack/`)

- `LandingStack.tsx`: skip link first, one `h1`, "Open my apps" on every Card, polite live region, `inert` on every non-top Card, Previous and Next buttons and tappable edges at 44 px or larger. Card state (Build_Box text, chosen chip, send, offline and failure state) lives in `LandingStack` state, so unmounting or hiding a Card loses nothing (1.8). Cards stay mounted and use `inert` and `hidden` styling.
- `cards/BuildBoxCard.tsx` (reuses the existing build and speech code now in `Hero.tsx`), `SayDemoCard.tsx`, `ThemeDemoCard.tsx` (reuses `ThemeShowcase.tsx` and `themeShowcaseDemo.ts`), `GalleryCard.tsx` (reuses `landing/page/Gallery.tsx` and `gallery.ts`), `StoryCard.tsx`, `PrivacyCard.tsx`, `CreditsCard.tsx`.
- `cardCopy.ts`: the Card_Copy strings and `countWords`. A test counts every Card at 25 words or fewer (2.1).
- `landingStack.css`: 1-bit look (2 px borders, hard shadow, dither fills in CSS or SVG, Silkscreen headings), `@media (prefers-reduced-motion: reduce)` zeroes transitions, only `transform` and `opacity` animate, 150 to 300 ms.
- Retired and deleted: `Header.tsx`, `Hero.tsx` (logic moved), `HowItWorks.tsx`, `WhySection.tsx`, `StorySection.tsx`, `PrivacySection.tsx`, `Footer.tsx`, `PhoneMockup.tsx`, `phoneMockupStory.ts`, `scrollToSection.ts`. `content.ts` (holds `GITHUB_URL`) stays.

### Cover photo and fallbacks

- `src/schema/stack.ts`: `coverImageId` optional on Storefront, same Image_Id pattern as product `imageId`. Version 5 migration stamps only.
- `src/art/drawnPattern.ts`: `drawnPattern(seed: string, size): PatternSpec` pure and deterministic; `DrawnPattern.tsx` renders it as SVG with `aria-hidden`.
- `ShopHero.tsx`: image order cover, then available product photos, then Drawn_Pattern from the shop name. No emoji. Cover `alt` is the shop name. `ProductCard.tsx`: photo, else Drawn_Pattern from the product name; a failed load falls back with no error. `photoSrc.ts` gets a cover source resolver next to the product one.
- `shopEditor.ts` and `ShopEditor.tsx`: cover choose, replace, remove through the existing `PhotoField.tsx` and Photo_Pipeline. `storefrontToDraft` and the draft conversion carry `coverImageId`. The emoji input (`ShopEditor.tsx:240`) is removed; the draft still carries `emoji` so a save leaves the stored value unchanged (3.10).
- Image paths: each file in the owner list below that mentions `imageId` handles `coverImageId` too. `publisher.ts` dedupes ids with a Set so a shared id uploads once (4.7), and deletes unreferenced server photos after an update (4.8). The public response carries `coverImageId` through the existing Storefront schema (4.11). `sanitize.ts` removes any AI-written `coverImageId` and, for edits, restores the existing one (4.14, 4.15). `infra/handler.ts` and `infra/promptFormat.ts` reject or drop the key on the server side (4.13). No log line prints either id (4.16).

### Develop effect (P3)

- `src/photos/dither.ts`: `dither(rgba: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray` with a Bayer 8x8 matrix. Output has length `w*h*4`, each pixel is `0,0,0,255` or `255,255,255,255`.
- `src/storefront/customerPage/DevelopImage.tsx`: one `img` with `crossOrigin="anonymous"`, canvas drawn from that element and hidden from assistive technology, opacity-only cross-fade of 900 ms or less, once per photo (a module `Set` of developed ids). On `crossOrigin` error it reloads once without it and shows the plain photo. Canvas, `getImageData` or dither failure shows the plain photo. `data:` and `blob:` addresses take the same path.
- `developLoop.ts`: one shared `requestAnimationFrame` loop for the whole page.
- Classic_Hold: for Theme `classic` the photo stays dithered and a 44 px button with text and `aria-pressed` toggles it. Reduced_Motion shows colour at once, except under `classic`, where the toggle switches with no movement.
- The existing photo response headers already allow this (5.7). No server change.

### Compositions (P4)

- `themes.ts`: `ThemeLayout` widens to `'grid' | 'list' | 'stack' | 'editorial' | 'menu' | 'poster' | 'filmstrip'`. Assignments: `classic` stack, `modern` editorial, `cafe` menu, `street` poster, `dark` filmstrip. A theme whose Composition is dropped keeps its current `grid` or `list`.
- `customerPage.css`: one rule block per Layout_Id selected by `[data-layout='…']`. All literal style values stay in `themes.ts` variables so the existing literal scan passes. Rules for `.ps-timeline__step`, `.ps-handoff__link` and `.ps-btn` stay unchanged, because `orderStatusSync.test.ts:73` and `orderSummaryText.test.ts:132` read them.
- `StorefrontView.tsx`: when `layout === 'stack'` it wraps the same `ProductCard` list with `useFlip(size)`, marks non-top cards `inert`, and shows "Show full list". Other layouts add no markup. Text over photos sits on a solid surface variable.
- `ThemePreview` and the landing theme demo render through `StorefrontView`, so they get the same Composition.

### Home_Deck (P5)

`src/ui/HomeDeck.tsx` renders the saved apps as `ul > li`, same order as today, each opened by a 44 px control, fan drawn in CSS. Opening runs the flip animation (CSS, reduced-motion safe) and then calls the existing open handler. `HomeDashboard.tsx` mounts it in place of the current list. Backup, restore, alerts panel, badge, dashboard and chat box are untouched. `App.tsx` is not changed for P5.

## Data Models

```ts
// src/schema/stack.ts
StorefrontSchema: coverImageId?: ImageId   // same pattern as Product.imageId; Product.emoji stays
// src/schema/migrations.ts
CURRENT_SCHEMA_VERSION = 5                  // MIGRATIONS[4] = (s) => s; stamp only
// src/photos/stripPhotos.ts
export const IMAGE_KEYS = ['imageId', 'coverImageId'] as const
// src/storefront/theme/themes.ts
type ThemeLayout = 'grid' | 'list' | 'stack' | 'editorial' | 'menu' | 'poster' | 'filmstrip'
// src/storefront/server/images.ts
MAX_IMAGES_PER_SHOP = 51
```

No new IndexedDB table. No new backend route.

## File ownership by wave

Each file has one owner per wave. Within a wave, owners never share a file. Owner names are labels for later task assignment. A file not listed is read-only for this feature. Nothing outside `src/`, `infra/`, `.kiro/steering/` and `CREDITS.md` is touched, and `infra/.env` is never opened.

**Wave 1: foundations (all four owners run in parallel)**

| Owner | Paths |
|---|---|
| W1-schema | `src/schema/stack.ts`, `src/schema/migrations.ts`, `src/schema/migrations.test.ts`, `src/schema/stack.test.ts`, `src/schema/storefrontRoundTrip.property.test.ts`, `src/photos/stripPhotos.ts` (adds `IMAGE_KEYS`) |
| W1-flip | `src/flip/flipController.ts`, `src/flip/useFlip.ts`, `src/flip/flipController.property.test.ts` (Property 1), `src/flip/useFlip.test.ts` |
| W1-art | `src/photos/dither.ts`, `src/photos/dither.property.test.ts`, `src/art/drawnPattern.ts`, `src/art/DrawnPattern.tsx`, `src/art/drawnPattern.test.ts` |
| W1-server | `src/storefront/server/images.ts`, `src/storefront/server/images.property.test.ts` (title wording only, 50 to 51) |

**Wave 2: P1 and P2 (owners run in parallel; verification gate after this wave, Requirement 10.1)**

| Owner | Paths |
|---|---|
| W2-landing | `src/App.tsx` (only if the landing props change; expected no edit), `src/landing/page/LandingPage.tsx`, `src/landing/page/landingPage.css` (deleted or replaced by `src/landing/stack/landingStack.css`), `src/landing/stack/**` (new), `src/landing/page/{Gallery,ThemeShowcase,content,themeShowcaseDemo}.ts*` (edit only if imports break), deletion of `Header.tsx`, `Hero.tsx`, `HowItWorks.tsx`, `WhySection.tsx`, `StorySection.tsx`, `PrivacySection.tsx`, `Footer.tsx`, `PhoneMockup.tsx`, `phoneMockupStory.ts`, `scrollToSection.ts`, `src/landing/page/landingPage.test.ts`, `src/landing/page/themeShowcase.property.test.ts`, `src/storefront/sourceScans.test.ts` |
| W2-local-paths | `src/photos/imageStore.ts`, `src/photos/imageStore.test.ts`, `src/photos/imageLifetime.property.test.ts`, `src/photos/pipeline.test.ts`, `src/data/backup.ts`, `src/data/backupPhotos.property.test.ts`, `src/data/backupPhotos.test.ts`, `src/data/versionHistory.ts` (only if cover restore needs it), `src/share/{linkHandler,orderForm,stackShare}.ts`, `src/copy/makeItMine.ts`, `src/copy/makeItMine.property.test.ts`, `src/copy/copyAndFamilyLine.test.ts`, `src/ai/{requestShape,sanitize,client}.ts`, `src/ai/themes.test.ts`, `src/ai/themes.property.test.ts`, `src/ai/prompt.test.ts`, `src/photos/coverPaths.property.test.ts` (Property 2, new) |
| W2-publish | `src/storefront/publisher.ts`, `src/storefront/publisher.test.ts`, `src/storefront/publisher.property.test.ts`, `src/storefront/api/contract.ts`, `src/storefront/api/storefrontClient.ts`, `src/storefront/localDevApi.ts`, `src/storefront/localDevApi.test.ts`, `src/storefront/localDevImages.test.ts`, `src/storefront/server/{service,adapter,memoryAdapter}.ts`, `src/storefront/server/service.test.ts`, `src/storefront/server/ddbAdapter.test.ts`, `infra/handler.ts`, `infra/promptFormat.ts`, `infra/storefrontHandler.ts`, `infra/types.ts`, `src/ui/PublishSheet.tsx`, `src/ui/publishSheetPhotos.test.ts` |
| W2-editor | `src/storefront/shopEditor.ts`, `src/storefront/shopEditor.test.ts`, `src/ui/ShopEditor.tsx`, `src/ui/PhotoField.tsx`, `src/ui/ThemePreview.tsx`, `src/ui/VersionHistorySheet.tsx`, `src/ui/shopEditor.render.test.ts`, `src/ui/photoField.test.ts`, `src/ui/shopPhotoThemeFlow.integration.test.ts`, `src/ui/rewind.test.ts`, `src/ui/themePicker.render.test.ts` (emoji and fallback lines only) |
| W2-customer | `src/storefront/customerPage/{ShopHero,ProductCard,photoSrc,StorefrontView}.tsx` (`photoSrc.ts`), `src/storefront/customerPage/customerPage.css` (cover and Drawn_Pattern rules), `src/storefront/customerPage/customerPage.property.test.ts` (emoji test at 138-160 only) |

**Wave 3: P3 Develop effect**

| Owner | Paths |
|---|---|
| W3-develop | `src/storefront/customerPage/DevelopImage.tsx`, `developLoop.ts`, `develop.test.ts` (new), `ProductCard.tsx`, `ShopHero.tsx`, `StorefrontView.tsx` (passes `hold` and reduced-motion), `customerPage.css` (develop rules), `src/ui/ThemePreview.tsx` (only if it needs the `hold` prop) |

**Wave 4: P4 Compositions (one owner per theme only after the shared files below are done)**

| Owner | Paths |
|---|---|
| W4-compose | `src/storefront/theme/themes.ts`, `src/storefront/theme/themeIds.ts` (only if types move), `src/storefront/theme/themes.test.ts`, `src/storefront/customerPage/ThemedRoot.tsx`, `StorefrontView.tsx`, `customerPage.css`, `src/storefront/customerPage/compositions.property.test.ts` (Property 4, new), `src/storefront/customerPage/customerPage.property.test.ts` (layout tests at 386-420 only), `src/ui/themePicker.render.test.ts` (line 52 `data-layout="list"` only) |

Dropping a theme's Composition is a one-line edit to its `layout` in `themes.ts` and its CSS block, both inside this single owner.

**Wave 5: P5 and documents**

| Owner | Paths |
|---|---|
| W5-deck | `src/ui/HomeDeck.tsx`, `src/ui/homeDeck.test.ts` (new), `src/ui/HomeDashboard.tsx`, `src/flip/**` (read only) |
| W5-docs | `.kiro/steering/retro-style.md`, `storefront-themes.md`, `product.md`, `security.md`, `stack-schema.md`, `tech.md`, `CREDITS.md` |

Shared-file rule summary: `src/schema/stack.ts` W1 only. `App.tsx` W2 only. `StorefrontView.tsx` and `customerPage.css` W2, W3, W4 in that order, never in parallel. `themes.ts` W4 only. `ThemedRoot.tsx` W4 only. `HomeDashboard.tsx` W5 only. `src/repoScans.test.ts` is read-only and must pass unchanged.

## Existing tests to update (re-checked by grep)

| Test | Lines | Reason |
|---|---|---|
| `src/landing/page/landingPage.test.ts` | 93 (section order), 135-150 (Header), 162-205 (palette), 215-290 (Phone_Mockup, reduced motion) | Landing_Stack replaces the page and Phone_Mockup |
| `src/storefront/sourceScans.test.ts` | 80-170 (landing file list, Phone_Mockup scan at 159-167) | Retargeted to `src/landing/stack` and the demo Card. Lines 36 and 55 (CSS literal scan, CSP) stay and must still pass |
| `src/storefront/theme/themes.test.ts` | 47-51 | Expects only `grid` and `list` layouts |
| `src/ui/themePicker.render.test.ts` | 52 | Expects `data-layout="list"` |
| `src/storefront/customerPage/customerPage.property.test.ts` | 138-160 (emoji or placeholder), 386-420 (layouts) | Drawn_Pattern replaces emoji; new Layout_Ids |
| `src/ui/shopPhotoThemeFlow.integration.test.ts` | 152-160 | Expects the product emoji in the preview |
| `src/ui/rewind.test.ts` | 163-176 | **Not in requirements 8.9.** Expects `🍩` in `RewindPreview` output. Needs the Drawn_Pattern assertion instead. Flagged for requirements. |
| `src/storefront/server/images.property.test.ts` | 167 | Title says 50; code uses the constant, so only wording changes |
| `src/storefront/shopEditor.test.ts` | 53, 65 | Draft keeps `emoji`, so these lines stay valid. Extended for `coverImageId` only |
| `src/schema/storefrontRoundTrip.property.test.ts` | 9, 25 | Generator extended with `coverImageId`; emoji generator stays (field remains) |
| `src/ai/*.test.ts`, `src/photos/*.test.ts` | various | Extended for `coverImageId`, not relaxed |

Checked and needing no edit: `src/schema/migrations.test.ts`, `landingThemes.property.test.ts` and `stack.forkedFrom.property.test.ts` compare against `CURRENT_SCHEMA_VERSION`; `src/storefront/pureModules.test.ts:110` checks a Stack `version`, not the schema version; `src/storefront/server/service.test.ts:78-80` tests the 16-character emoji limit, which stays; `src/share/orderSummaryText.test.ts:48` tests emoji in order text, unrelated.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Flip stays in range and inverts

For any stack size from 1 to 50 (including the Landing_Stack sizes 5 to 7, the Classic Product count and Home_Deck sizes), any starting index in range and any sequence of next and previous Flips, the Card_Index SHALL stay an integer from 0 to n-1, and a next Flip followed by a previous Flip (and the reverse) SHALL return the same index.

**Validates: Requirements 1.3, 1.4, 6.3, 7.5**

### Property 2: The cover never leaks and always survives backup

For any Stack with a `coverImageId` and any random mix of product `imageId` values, the Share_Link payload, the order-form link payload, the local Copy_Stack, the server copy payload and the AI request SHALL contain neither the key `coverImageId` nor its value, and a Backup_File round trip SHALL restore the same `coverImageId` and its Image_Row.

**Validates: Requirements 4.5, 4.12, 4.13, 4.14**

### Property 3: Dither output is 1-bit, deterministic and size-preserving

For any width and height from 1 to 64 and any RGBA pixel array of length width times height times 4, `dither` SHALL return an array of the same length whose every pixel is black or white with full alpha, and two calls with the same input SHALL return equal output.

**Validates: Requirements 5.1, 5.2**

### Property 4: Five themes, one content

For any valid Storefront, rendering `StorefrontView` under each of the five Themes SHALL show the same Products, names, prices, descriptions, categories and controls, in the same DOM order, once Layout_Id-specific chrome (the "Show full list" control, flip buttons and the live region) is excluded.

**Validates: Requirements 6.8, 6.9**

## Error Handling

- **Flip**: `size` of 0 returns index 0. A swipe starting in a Flip_Exempt_Element, or with `|dx| < 48`, is ignored.
- **Landing_Stack**: no network call on load. If the Build_Box send fails, the typed words stay and a retry button appears. If a Card throws while rendering, the other Cards and "Open my apps" stay usable through an error boundary on each Card.
- **Images**: a missing Image_Row, failed load or failed cover falls to the next fallback with no error text. A `coverImageId` that fails the Image_Id pattern fails schema parse, as `imageId` does today.
- **Develop effect**: `crossOrigin` load error reloads once without it. Canvas, pixel read or dither failure shows the plain colour photo.
- **Publish**: the 52nd distinct photo returns the existing 409 or `limit` response; update still deletes unreferenced photos first.
- **Migration**: version 4 data loads unchanged and is stamped 5 on next save.

## Testing Strategy

Property-based testing applies to the four pure areas above (flip index logic, copy and backup key handling, dither, theme content invariance). It does not apply to the CSS look, animation, focus order or contrast, which use example and source-scan tests.

**Property tests** use fast-check, already a dev dependency. Each runs at least 100 iterations, has one test per property, and carries a tag comment `Feature: living-stack, Property N: <text>`.

1. `src/flip/flipController.property.test.ts`: Property 1.
2. `src/photos/coverPaths.property.test.ts`: Property 2. It reuses the generators in `src/copy/makeItMine.property.test.ts` and `src/data/backupPhotos.property.test.ts`.
3. `src/photos/dither.property.test.ts`: Property 3.
4. `src/storefront/customerPage/compositions.property.test.ts`: Property 4. It follows `customerPage.property.test.ts` (`renderToStaticMarkup`, `withoutLayoutAttrs`). Photo-free Storefronts keep the markup static; photo chrome is excluded by selector.

**Example and unit tests**:

- Landing_Stack: card count 5 to 7 and order; word count of each Card at 25 or fewer; Build_Box state survives a flip away and back; every non-top Card has `inert`; focus lands on the new heading and the live region reads "Card 3 of 7"; skip link first; "Open my apps" on every Card; Flip_Exempt_Element cases (text input, button, slider); no `fetch` on load; every colour pair at 4.5 to 1 (text) and 3 to 1 (borders, focus).
- Source scans (`sourceScans.test.ts`, `repoScans.test.ts`): no raster file, no remote asset, no trademarked product name (built from string parts), `rel="noopener noreferrer"` on external links, steering files keep the required words and `fileMatchPattern` values.
- Drawn_Pattern: same seed gives the same spec; Hero markup contains no emoji.
- Schema: v4 fixture migrates to v5 with no data change; `coverImageId` rejects URLs and `data:` strings.
- Photos and publish: shared Image_Id uploads once; 51 distinct photos accepted and the 52nd rejected; unpublish deletes the cover; GC keeps a cover referenced only by an older version.
- Develop effect: runs once per photo; `crossOrigin` failure falls back; Classic toggle has `aria-pressed`; Reduced_Motion skips the dithered stage (non-classic).
- Home_Deck: list semantics, order, 0, 1 and 50 apps.
- Manual checks (not marked done by the developer): listed in Requirement 10.4.

**Verification gates**: `npm test`, `npx tsc -b`, `npm run build` and `npm run lint` after Wave 2 and again at the end. No deploy, commit or push.
