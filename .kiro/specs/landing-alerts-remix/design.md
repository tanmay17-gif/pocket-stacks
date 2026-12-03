# Design Document

## Overview

This feature replaces the Classic_Style landing page with a full-colour marketing page, extends order alerts to every published shop and every screen, adds a WhatsApp handoff on the customer order confirmation, and adds "Make it mine" copying plus a Rewind slider over version history.

Nothing here is a new data layer. The design reuses:

- **`forkedFrom`** (`src/schema/stack.ts`) — extended to an optional chain (`forkedFrom.from`), schema version bumped, with a migration for the old shape.
- **Share_Link import** (`src/share/stackShare.ts`, `src/ui/SharePreviewCard.tsx`) — the existing "Add to My Apps" write path becomes the shared `makeItMine()` code path, also used for Published_Shop copies.
- **`restoreToVersion`** and the `stackVersions` table (`src/data/versionHistory.ts`, `src/data/db.ts`) — the Rewind_Slider is a new UI (`VersionHistorySheet.tsx`) over this existing function; no change to its transaction logic.
- **`startOrdersPoller`** (`src/storefront/ordersPoller.ts`) — one call per Published_Shop instead of one call per open Orders_Inbox; interval/backoff logic (`nextPollDelayMs`) is reused unchanged, only the per-shop interval table and the single-tab leader selection are added.
- **The five Themes and Customer_Page_Components** (`src/storefront/theme/`, `src/storefront/customerPage/`) — the Theme_Showcase renders `StorefrontView`/`CustomerPage` components directly against a demo Storefront; no new theme markup.
- **Gallery and Returning_Flag** (`src/landing/gallery.ts`, `src/landing/returningFlag.ts`, `src/landing/routing.ts`) — reused as-is; the new Landing_Page is the thing that mounts around them.

## Architecture

```mermaid
flowchart TD
    subgraph Landing_Page [new: src/landing/page/*]
        Header --> Hero
        Hero --> ThemeShowcase[Theme_Showcase]
        ThemeShowcase --> Gallery[existing Gallery]
        Gallery --> HowWhy[How-it-works / Why / Story / Privacy]
    end
    ThemeShowcase -->|renders| CPC[existing Customer_Page_Components]

    subgraph AlertCenter [new: src/alerts/*]
        Poller1[Poller per Published_Shop\nreused startOrdersPoller] --> Ledger[Alert_Ledger table]
        Ledger --> Badge/Toast/Sound/Vibration/Notification
    end

    subgraph CustomerSide [extends existing]
        OrderConfirmation --> WaHandoff[new: WhatsApp_Handoff builder]
    end

    subgraph Copy [new: src/copy/*]
        ShareImport[existing Share_Link import] --> MakeItMine[makeItMine\nshared code path]
        PublicLink[existing Public_Link] --> MakeItMine
        MakeItMine --> CopyStack[Copy_Stack via existing saveStack]
    end

    subgraph Rewind [extends existing VersionHistorySheet]
        Slider[Rewind_Slider] --> Preview[buildSnapshot: inverse patches, read-only]
        Slider --> Restore[restoreToVersion, unchanged]
    end
```

New top-level folders: `src/landing/page/` (Landing_Page sections), `src/alerts/` (Alert_Center, Alert_Ledger, toast/notification channels), `src/copy/` (Make_It_Mine). Everything else is an extension of an existing file.

## Components and Interfaces

### Landing page (`src/landing/page/`)

- `LandingPage.tsx` — top-level layout, section order, skip link, lazy-loaded chunk (existing `LandingPage.tsx` is extended/renamed into this structure; routing via `chooseScreen` is unchanged).
- `Header.tsx`, `Hero.tsx`, `PhoneMockup.tsx`, `ThemeShowcase.tsx`, `HowItWorks.tsx`, `WhySection.tsx`, `StorySection.tsx`, `PrivacySection.tsx`, `Footer.tsx` — one component per section, each a landmark with an `h2`.
- `ThemeShowcase.tsx` takes a fixed demo `Storefront` (from a Starter_Stack, photo-free) and a `themeId` state, and renders the existing `StorefrontView` read-only, scoping the Theme's CSS variables to its own container element only.
- `PhoneMockup.tsx` is a pure component driven by a small state machine (`phoneMockupStory.ts`) of four scenes; respects `prefers-reduced-motion` and `IntersectionObserver`/`visibilitychange` to pause.

### Alerts (`src/alerts/`)

- `alertCenter.ts` — pure function `reduceOrdersToAlerts(ledger: Set<OrderId>, orders: Order[]): { toRaise: Order[]; ledger: Set<OrderId> }`. Given the current Alert_Ledger and a poll's orders, returns which orders are new (not in the ledger and not part of the shop's initial snapshot) and the ledger updated to include them, written before the Alert_Channels fire.
- `alertLedgerRepo.ts` — thin Dexie wrapper over the new `alertLedger` table (`orderId` primary key, `shopId`), using a DB version bump like the existing `publications`/`images` additions.
- `multiShopPoller.ts` — starts one `startOrdersPoller` per Published_Shop (reusing the existing function unchanged), with per-shop interval selection (Requirement 11.4) and a leader lock (Web Locks API, `localStorage` lease fallback) so only one tab polls.
- `channels/toast.ts`, `channels/sound.ts`, `channels/vibration.ts`, `channels/notification.ts` — one small module per Alert_Channel, each a thin wrapper around a browser API, called from `alertCenter.ts`'s side-effect shell (not the pure reducer).
- `AlertSettingsPanel.tsx`, `OrderAlertToast.tsx` — UI, reusing existing `OrdersInbox`/toast primitives where present.

### WhatsApp handoff (`src/share/orderSummaryText.ts`)

- `buildOrderSummaryText(order, storefront): string` — pure function, the Customer_Bundle function required by 12.16: imports only from `src/schema/` and `src/storefront/theme` types, nothing from `src/ui/`, `src/data/`, `src/ai/` or the Publisher.
- `OrderConfirmation` (existing Customer_Page screen) calls this plus the existing `openWaMe`-style link builder (pattern already in `src/share/stackShare.ts`) to render the `wa.me` link.

### Make it mine (`src/copy/`)

- `makeItMine.ts` — `buildCopyStack(source: CopySource): Stack`, a pure function used by both the Share_Link path (already-decoded Stack, no network) and the Published_Shop path (one `GET` to a new `/storefronts/:slug/copy` endpoint returning a `Copy_Payload`). Strips everything outside `Private_Data`'s complement, sets `forkedFrom`, clears `whatsapp`, renames on collision, and validates with `StackSchema` before the caller saves it with the existing `saveStack`.
- `SharePreviewCard.tsx` and a new `CopyLinkScreen.tsx` (opened from the Customer_Page's "Make it mine" link) both call `buildCopyStack` then `saveStack` — one code path, two entry points, matching Requirement 13.1.
- `CopyPermission` — new optional boolean field on `StorefrontSchema`, defaulted `false`; `publisher.ts`'s publish/update request carries it unchanged.
- Backend: `infra/handler.ts` gains a `copy` read route that 403s when `copyPermission` is false, and otherwise returns the same shape `buildCopyStack` expects.

### Family line (`src/ui/FamilyLine.tsx`)

- Pure render function over `Stack['forkedFrom']`, walking `.from` up to 10 levels, rendered as plain text. Shown under the Stack name on `HomeDashboard.tsx` and the Stack screen header; hidden on `CustomerPage.tsx`/`TrackingPage.tsx`.

### Rewind (`src/ui/VersionHistorySheet.tsx`, extended)

- `buildVersionSnapshot(stack, versions, targetVersionId)` — pure function extracted from the body of `restoreToVersion` (same inverse-patch-folding logic), used by the new Rewind_Slider for the read-only preview so the preview and the actual restore share one code path.
- `RewindSlider.tsx` — a native `input[type=range]` with `aria-valuetext`, calling `buildVersionSnapshot` on drag and the existing `restoreToVersion` on confirm.

## Data Models

```ts
// src/schema/stack.ts — forkedFrom becomes a chain; schemaVersion bump + migration.
interface ForkedFrom {
  name: string
  version: number
  from?: ForkedFrom // up to 10 levels (Requirement 14.3)
}

// src/schema/stack.ts — StorefrontSchema gains:
copyPermission?: boolean // default false (Requirement 13.3)

// src/data/db.ts — new table, additive Dexie version bump like `images`/`publications`:
interface AlertLedgerRow {
  orderId: string   // primary key
  shopId: string     // Published_Shop's stackId
  raisedAt: string    // ISO 8601
}

// src/alerts/alertCenter.ts
type AlertReduceResult = {
  toRaise: Order[]
  ledgerAdditions: AlertLedgerRow[]
}
```

No other schema changes. `Copy_Payload` is an in-memory shape (not persisted), equal to the subset of `Stack`/`Storefront` fields listed in Requirement 13.8.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Copies never contain private data

For any Copy_Source Stack built with random combinations of records, Orders, bills, an Owner_Token, a slug, a Publication, a Shop_Number, phone numbers, customer names and Image_Ids, running `buildCopyStack` and saving its result SHALL produce a serialized Copy_Stack and a set of written IndexedDB rows that together contain none of those private values.

**Validates: Requirements 13.8, 13.9, 13.10, 13.11, 13.19**

### Property 2: Rewind exact restore and round trip

For any Stack and any sequence of patches building its version history, restoring to version *i* with `restoreToVersion` SHALL leave the stored Stack deeply equal to `buildVersionSnapshot` of version *i*; and restoring to version *i* and then restoring forward to the step that was newest before the first restore SHALL leave the stored Stack deeply equal to the Stack as it stood before the first restore.

**Validates: Requirements 15.5, 15.15, 15.16**

### Property 3: One order, one alert

For any sequence of poll results that delivers a given Order_Id any number of times, in any order, across any number of Published_Shops and across two simulated tabs sharing one Alert_Ledger, running that sequence through `reduceOrdersToAlerts` SHALL raise exactly one Order_Alert for that Order_Id.

**Validates: Requirements 9.5, 9.10, 9.15, 11.13**

### Property 4: No secret ids in the WhatsApp text

For any Order and any Storefront, the string returned by `buildOrderSummaryText` SHALL contain none of the Order's `Order_Id`, `Client_Request_Id`, or any `Image_Id`, and none of the Storefront's slug.

**Validates: Requirements 12.4, 12.15**

### Property 5: Family chain round trip

For any valid `forkedFrom` chain of up to 10 levels, serializing the Stack to JSON and parsing it back with `StackSchema` SHALL yield an equal `forkedFrom` chain.

**Validates: Requirements 14.3, 14.9**

### Property 6: Theme showcase content invariance

For any demo Storefront and all five Theme ids, rendering the Theme_Showcase with that Storefront SHALL show the same demo text, Products and prices regardless of which Theme id is selected.

**Validates: Requirement 5.11**

## Error Handling

- **Make_It_Mine**: `buildCopyStack`/`StackSchema.parse` failure aborts before any `saveStack` call; the Published_Shop copy endpoint's 403 (Copy_Permission off) surfaces as the existing "copy not allowed" short message. No partial write (Requirements 13.5, 13.14).
- **Rewind**: `restoreToVersion`'s existing transaction already aborts cleanly on schema or Dexie failure (Requirement 15.9); unchanged.
- **Orders_Poller (multi-shop)**: per-shop failure doubles only that shop's delay (existing `nextPollDelayMs` behavior); an Unauthorized rejection stops only that shop's poller and shows the existing re-publish message (Requirement 11.8), unchanged from `live-storefront`.
- **Alert channels**: a `Notification` permission denial or absence disables only the system-notification switch and leaves toast/sound/vibration working (Requirement 10.10); a missing Vibration API hides that one option (Requirement 10.8).
- **WhatsApp handoff**: a missing or short Shop_Number hides the link and falls back to the existing tracking display (Requirement 12.10); no network call is made to build the link (Requirement 12.13).
- **Phone_Mockup / Theme_Showcase**: both run with no network access; a missing demo Storefront or font file falls back to the Starter_Stack's emoji/base font rather than throwing.

## Testing Strategy

**Property tests** (fast-check, ≥100 iterations each, tagged `Feature: landing-alerts-remix, Property N: <text>`):

1. `src/copy/makeItMine.property.test.ts` — Property 1.
2. `src/data/versionHistory.property.test.ts` (extended) — Property 2.
3. `src/alerts/alertCenter.property.test.ts` — Property 3.
4. `src/share/orderSummaryText.property.test.ts` — Property 4.
5. `src/schema/stack.forkedFrom.property.test.ts` — Property 5.
6. `src/landing/page/themeShowcase.property.test.ts` — Property 6.

**Unit and integration tests** (concrete examples, not property-based, per Requirement 16.7–16.9):

- Landing_Page: section order, contrast-ratio table (computed, asserted against WCAG thresholds), reduced-motion zero-duration rule, skip-link focus order.
- Alert_Settings defaults (all off), vibration-option hidden when API absent, notification switch reverting after permission revocation.
- Orders_Poller interval table (≤3 vs >3 shops) and backoff caps, single-tab leader election.
- Copy_Permission default `false` for shops published before and after this feature.
- Render tests: `CustomerPage` has no editing control; `ThemeShowcase` renders via the real `Customer_Page_Components` (asserted by import/usage, not a markup copy).
- Source scan test (`sourceScans.test.ts`, extended): no external origin outside the allowed `wa.me`, GitHub and configured API hosts; no occurrence of the 1980s product's name, built from string parts in the test so the literal name never appears in the repository.

PBT is not used for the Landing_Page's visual layout, the source scan, or the poller's wall-clock scheduling — those are deterministic/configuration checks better suited to example-based and snapshot-style tests.
