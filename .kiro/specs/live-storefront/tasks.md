# Implementation Plan: Live Storefront

## Overview

The plan follows the design in TypeScript: schema first, then a shared contract and pure server logic that run in an in-memory local API, then the owner and customer features on top of it. The AWS SAM backend comes last and reuses the same contract and pure logic. All tests, including the seven fast-check property tests, are required and sit near the end. Each top-level task is sized for one run.

## Tasks

- [x] 1. Storefront schema, migration and patches
  - [x] 1.1 Add Storefront and Product to the Stack schema
    - Add `ProductSchema` and `StorefrontSchema` to `src/schema/stack.ts` (max 50 products, unique ids, integer non-negative prices, optional `emoji` of up to 16 characters, all other strings up to 500 characters, unknown keys stripped)
    - Add optional `storefront` to `StackSchema` and bump `schemaVersion` by one
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8_

  - [x] 1.2 Add the schemaVersion 1 to 2 migration
    - Add `migrateStorefrontAdd` in `src/schema/migrations.ts`, register it, and set the current version
    - Keep cards, collections, questions and settings unchanged; add no storefront
    - _Requirements: 1.9, 1.10, 1.11_

  - [x] 1.3 Add Storefront patch operations with inverses
    - Add `setStorefront` and `updateProduct` arms to the `Patch` union in `src/data/db.ts`, each carrying its inverse data
    - Apply and undo them in the existing patch code so Undo restores the Stack exactly
    - _Requirements: 1.12, 1.13_

  - [x] 1.4 Add the publications table and keep publish state out of the Stack
    - Add a Dexie `publications` table (`stackId`, `slug`, `ownerToken`, `publishedAt`) with a version bump, plus `PublicationSchema` and `getPublication`, `savePublication`, `clearPublication` in `src/storefront/publicationStore.ts`
    - The slug and Owner_Token are never part of the Stack JSON, version history or AI input
    - Add `stripPublishState(stack)` and apply it when building share links; forking a stack from a share link creates no `publications` row
    - _Requirements: 3.2, 3.14, 3.15, 1.14_

- [x] 2. Shared contract, server logic and local in-memory API
  - [x] 2.1 Create the shared Zod contract
    - Create `src/storefront/api/contract.ts` with slug, publish, update, public storefront, cart line, order create, order, status update, conflict response, poll schemas and `BODY_LIMITS` (100 KB publish, 16 KB order create, 1 KB for other routes with a body)
    - `clientRequestId` is validated with `z.uuid()`
    - Strip unknown keys; error responses carry field names only, never submitted values
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 5.7, 5.8, 5.9, 5.14, 9.18, 9.19, 6.19_

  - [x] 2.2 Implement pure server logic, the async token module and the storage adapter interface
    - Create `src/storefront/server/token.ts` using only Web Crypto and async functions: `generateOwnerToken` (at least 32 bytes from `crypto.getRandomValues`, base64url), `hashToken` (`crypto.subtle.digest` SHA-256, hex), `verifyToken` (hash then constant-time compare) and `constantTimeEqualHex`
    - No import of `node:crypto` or `crypto` anywhere under `src/`
    - Create `pricing.ts`, `transitions.ts` and the `OrderStoreAdapter` interface (`transactCreateOrder` with `attribute_not_exists` semantics on order and idempotency items, `getOrderByClientRequestId`, `conditionalUpdateStatus` with expected-status semantics, `incrementCounter`)
    - Create `memoryAdapter.ts` (in-memory Map) implementing the same semantics
    - _Requirements: 3.1, 3.3, 3.5, 3.12, 3.13, 5.1, 5.2, 5.3, 5.5, 5.6, 5.16, 5.17, 6.1, 6.2, 6.3, 6.5_

  - [x] 2.3 Implement the storefront service over the adapter
    - Create `src/storefront/server/service.ts`: publish (slug with random suffix, unique; owner token via the token module, store hash only), update, unpublish, public read, create order, order read, owner poll, status change
    - Create order: validate body size and schema, enforce per-IP publish and per-IP and per-shop order rate limits, price on the server, generate the order id from at least 16 random bytes, run the order transaction with `attribute_not_exists` on the order and idempotency items; on a lost race or retry read the existing order through the idempotency item and return it with its customer details (201 new, 200 existing)
    - Status change: check the owner token, read the current status, return the order for a repeat, return 409 with the current order for a disallowed transition, write with a condition on the current status and map a failed condition to 409 with the re-read current order
    - Check the owner token on every owner operation and return one generic unauthorized error that does not reveal whether the shop exists
    - Keep prices in existing orders unchanged after a storefront update
    - _Requirements: 2.6, 2.7, 2.10, 2.11, 2.14, 3.1, 3.3, 3.4, 3.5, 3.6, 4.11, 5.1, 5.4, 5.9, 5.10, 5.12, 5.13, 5.15, 5.16, 5.17, 5.18, 6.3, 6.4, 6.19, 9.10, 9.17, 9.18, 9.19_

  - [x] 2.4 Implement the client and the local dev API
    - Create `src/storefront/api/storefrontClient.ts` with typed errors (unauthorized, not found, rate limited, payload too large, conflict carrying the current order), Zod-validated responses and base URL selection
    - Create `src/storefront/localDevApi.ts` using the service and a `localStorage` adapter: all state lives in `localStorage` under one key and survives reload; `BroadcastChannel` carries only a change notice and receivers re-read `localStorage`, never trusting the message as state
    - Bind the dev API through a static `import.meta.env.VITE_LOCAL_DEV` branch with a dynamic import, show `LOCAL_DEV_BANNER_TEXT` ("local test data"), and exclude the dev API from production builds
    - _Requirements: 10.3, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

- [x] 3. Publish, update and unpublish
  - [x] 3.1 Implement the publisher module
    - Create `src/storefront/publisher.ts`: `buildPublishSummary`, `hasNoAvailableProducts`, `confirmPublish`, `confirmUpdate`, `confirmUnpublish`
    - Send nothing before confirmation; send only the storefront section; store slug and owner token only in the `publications` Dexie table; throw before any request when no product is available
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.10, 2.12, 2.13, 3.2_

  - [x] 3.2 Add the publish screen, link, QR code and backup warning
    - Build the confirmation screen, the Public_Link (`?s=<slug>`), the QR code (canvas or SVG), share menu and `wa.me` share, and the closed-shop result of unpublish
    - Extend `src/data/backup.ts`: exclude `publications` unless the owner confirms a warning that anyone holding the file can manage the storefront; validate restored publications with `PublicationSchema`
    - _Requirements: 2.8, 2.9, 2.11, 3.8, 3.9, 3.10, 3.14_

- [x] 4. Customer page and order tracking
  - [x] 4.1 Implement cart, checkout validation, slug check and theme resolution
    - Create `src/storefront/customerPage/cart.ts`, `checkoutForm.ts`, `slug.ts`, `groupByCategory.ts`, `formatMoney.ts` and `orderMemory.ts`
    - Create `src/storefront/theme/themes.ts` with `THEME_VAR_NAMES`, `DEFAULT_THEME`, a static `THEMES` map, `resolveTheme(themeId)` (unknown ids, including `__proto__` and `constructor`, fall back to the default theme, using `Object.hasOwn`) and `applyTheme(el, vars)`
    - `themeId` is only a key into the static map and is never placed in a CSS string, class name or URL
    - _Requirements: 4.4, 4.5, 4.6, 4.7, 4.8, 10.9, 13.8, 13.9, 13.10_

  - [x] 4.2 Build the mobile customer page, checkout and tracking page
    - Product cards grouped under category headings (emoji, name, description, price, add control with quantity stepper capped at 99, unavailable products disabled and labelled), a sticky cart bar fixed to the bottom with item count and total shown only when the cart has items (with bottom padding so the last card is not covered), a cart sheet with the checkout form, and a tracking page with a status timeline (new, accepted, ready, delivered; current step highlighted with `aria-current="step"`; a cancelled state)
    - Checkout: required name and phone with messages beside the field, optional address and note, no payment step; generate `clientRequestId` with `crypto.randomUUID()` once per attempt and reuse it on retries and failures, create a new one only after success or a cart change; keep cart and form when the network fails and show a retry message
    - Store the order id in the browser, poll order status periodically while visible, show the closed message, and show "shop not found" for a malformed slug with no request
    - All styling through CSS custom properties (`var(--ps-...)`) in `customerPage.css`; no color, font, spacing, radius or shadow literals outside the default theme definition, so a later themes spec can restyle by `themeId`; apply `resolveTheme(storefront.themeId)` on a root element and the default theme before the storefront loads
    - Layout is fluid with no horizontal scroll from 320 px; every interactive control has a minimum 44 px target through `--ps-tap-min`
    - Render all text as plain text (no `innerHTML`, `dangerouslySetInnerHTML`, `eval`, `new Function`) and add an oxlint rule banning them
    - Add the Content Security Policy to the production `index.html` through a Vite `transformIndexHtml` step: `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'` plus the configured storefront and AI API origins; `img-src 'self' data: blob:`; `font-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'`
    - _Requirements: 4.1, 4.2, 4.3, 4.9, 4.10, 4.12, 4.13, 4.14, 4.15, 4.16, 4.17, 4.18, 2.11, 10.7, 10.8, 10.9, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10_

- [x] 5. Orders inbox, poller and importer
  - [x] 5.1 Implement the orders poller
    - Create `src/storefront/ordersPoller.ts` with `nextPollDelayMs` and `startOrdersPoller`: 5-second visible interval, backoff up to 5 minutes, pause offline, immediate poll on visible, stop on rejected token, no requests without a `publications` row, keep shown orders when a poll fails
    - _Requirements: 6.11, 6.12, 6.13, 6.14, 6.16, 6.17, 6.18_

  - [x] 5.2 Implement the order importer
    - Create `src/storefront/orderImporter.ts`: validate with Zod, import once per order id, mark unpaid, mark cancelled records, create a receiving collection in a new Stack version when needed (`ensureOrdersCollection`)
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9_

  - [x] 5.3 Build the orders inbox
    - List orders with name, line summary, total, status and time; show actions for allowed transitions, the new-order badge, and the off-by-default order sound
    - Wire the poller, importer and status updates; on a conflict response (409) show the current status from the response; show the "publish again" message on rejected token
    - _Requirements: 6.3, 6.6, 6.7, 6.8, 6.9, 6.10, 6.15, 6.17, 6.19, 6.20_

- [x] 6. Owner home dashboard
  - [x] 6.1 Implement dashboard figures and reminder links
    - Create `src/storefront/homeDashboard.ts`: `computeDashboardFigures` from local records and `buildReminderLink` (`wa.me`, no recipient when no phone)
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

  - [x] 6.2 Build the dashboard section
    - Show new orders, today's sales, unpaid total and a reminder button per unpaid entry, with tap targets of at least 44 pixels
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.8_

- [x] 7. AI integration
  - [x] 7.1 Make the AI builder storefront-aware
    - Extend the create/edit prompt in `src/ai/` for the optional `storefront` and Product shape; validate create responses and storefront patches with the schema
    - Keep sending only the user's words and the Stack structure
    - _Requirements: 1.12, 1.13, 1.14_

  - [x] 7.2 Add AI not-configured and daily-cap messages
    - Show "AI is not set up yet. You can still use your apps and edit them by hand." with no request when the URL is unset or the route says not configured; show the daily-limit message; keep the last valid Stack; never show "AI request failed" for not configured
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

- [x] 8. SAM backend
  - [x] 8.1 Write the SAM template
    - Create `infra/template.yaml`: one HTTP API with CORS limited to an `AppOrigin` parameter and stage throttling, one Node 22 Lambda, one on-demand DynamoDB table with TTL attribute `ttl`, a least-privilege role (`GetItem`, `PutItem`, `UpdateItem`, `Query` on the table with no AI permission), a `GeminiModelId` parameter with no hard-coded model id, and a `GeminiApiKey` parameter with `NoEcho: true`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.16_

  - [x] 8.2 Implement the Lambda storefront handler and DynamoDB adapter
    - Create `infra/storefrontHandler.ts` and `infra/server/ddbAdapter.ts` reusing the contract and service; route AI calls to `infra/handler.ts`
    - Order creation uses one `TransactWriteItems` with `attribute_not_exists(pk)` on the order item and on the idempotency item; on `TransactionCanceledException` read the idempotency item and the order it points to and return it; status updates use `UpdateItem` with a condition on the current status and map `ConditionalCheckFailedException` to 409 with the current order
    - Enforce body limits before JSON parsing (100 KB for `POST` and `PUT /storefronts`, 16 KB for order creation, 1 KB elsewhere) with 413; per-IP limit on `POST /storefronts`, per-IP and per-shop order limits (IP stored as a hash) with 429; AI daily cap; 90-day order TTL; response validation; logs with counts and error codes only
    - _Requirements: 9.4, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.17, 9.18, 9.19, 10.1, 10.2, 10.4, 10.5, 5.10, 5.16, 5.17, 5.18, 6.19, 3.11_

- [x] 9. Tests
  - [x] 9.1 Write property test for order totals
    - **Property 1: Order totals equal server-priced sum**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4**

  - [x] 9.2 Write property test for idempotent order creation
    - **Property 2: Order creation is idempotent under retries**
    - Use `fc.asyncProperty` with `fc.uuid()` ids, sequential and concurrent retries
    - **Validates: Requirements 5.9, 5.10, 5.11, 5.16, 5.17, 5.18**

  - [x] 9.3 Write property test for status transitions
    - **Property 3: Only allowed status transitions succeed**
    - **Validates: Requirements 6.1, 6.2, 6.5**

  - [x] 9.4 Write property test for migration
    - **Property 4: Schema migration preserves existing data**
    - **Validates: Requirements 1.9, 1.10, 1.11**

  - [x] 9.5 Write property test for owner tokens
    - **Property 5: Only the issued owner token authorizes owner endpoints**
    - Use `fc.asyncProperty` and await every token call
    - **Validates: Requirements 3.4, 3.5, 3.6, 3.7**

  - [x] 9.6 Write property test for import idempotence
    - **Property 6: Importing an order is idempotent**
    - Import the same order K times (1 to 10) and compare local records with a single import
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4**

  - [x] 9.7 Write property test for the storefront round trip
    - **Property 7: Storefront schema round trip**
    - Generate valid storefronts (emoji up to 16 characters, up to 50 products, unique ids); parse of the JSON serialization deep-equals the original
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7**

  - [x] 9.8 Write unit tests for pure modules and source scans
    - Cover publish summary, no-available-products, cart, checkout validation, slug format, `nextPollDelayMs`, `priceOrder` errors, first-write-wins idempotency, the lost-race read-existing path (mock a `TransactionCanceledException`), conditional status 409 with the current order, `ensureOrdersCollection`, dashboard figures, reminder links
    - Token module: known SHA-256 vector, token length and uniqueness, `constantTimeEqualHex`; `z.uuid()` rejects `'abc'`, empty and counter strings
    - Schema: 51 products, negative or non-integer price, duplicate ids, emoji of 16 accepted and 17 rejected, unknown keys stripped
    - Body limits: 100 KB + 1 publish and 16 KB + 1 order bodies return 413; per-IP publish limit rejects after the configured count
    - Share link and fork contain neither slug nor owner token; backup excludes the token until confirmed and validates it on restore
    - `resolveTheme` falls back to the default for `'nope'`, `''`, `'__proto__'`, `'constructor'`; every theme defines every variable
    - Source scans: no `node:crypto` or `crypto` import, no `eval`, `new Function`, `innerHTML` or `dangerouslySetInnerHTML` under `src/`; customer CSS has no color, font or length literals outside `var(...)`
    - Built `index.html` contains the expected CSP directives; `dist/` contains no `LOCAL_DEV_BANNER_TEXT`
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.12, 3.8, 3.9, 3.10, 3.12, 3.13, 3.14, 3.15, 4.6, 4.8, 5.5, 5.6, 5.9, 5.10, 5.14, 5.18, 6.11, 6.12, 6.19, 7.8, 8.2, 8.3, 8.7, 9.18, 9.19, 9.17, 10.7, 10.8, 10.9, 11.6, 13.8, 13.10_

  - [x] 9.9 Write integration tests for the service, local dev API and SAM template
    - Publish, read, unpublish; order lifecycle new to delivered; two-tab scenario with state surviving a simulated reload and a `BroadcastChannel` message alone never changing state
    - Parse `infra/template.yaml` and assert Node 22, on-demand billing, TTL attribute, CORS from `AppOrigin`, stage throttling, least-privilege IAM and no hard-coded model id
    - _Requirements: 2.11, 6.3, 6.15, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 11.3, 11.4, 11.7_

- [x] 10. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- All test sub-tasks, including the seven property tests, are required; none is marked optional
- Each task references requirements for traceability
- Property tests use fast-check with at least 100 iterations; properties that call async code use `fc.asyncProperty`
- Properties 6 (import idempotence) and 7 (storefront round trip) are required and covered by tasks 9.6 and 9.7
- Slug and Owner_Token live only in the `publications` Dexie table and never in the Stack, share links, forks or AI requests

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1"] },
    { "id": 2, "tasks": ["1.3", "2.2"] },
    { "id": 3, "tasks": ["1.4", "2.3"] },
    { "id": 4, "tasks": ["2.4", "4.1", "5.2", "6.1"] },
    { "id": 5, "tasks": ["3.1", "5.1", "7.1"] },
    { "id": 6, "tasks": ["3.2", "4.2", "5.3", "6.2", "7.2", "8.1"] },
    { "id": 7, "tasks": ["8.2"] },
    { "id": 8, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "9.9"] },
    { "id": 9, "tasks": ["10"] }
  ]
}
```
