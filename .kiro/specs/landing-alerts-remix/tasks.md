# Implementation Plan: landing-alerts-remix

## Overview

The design uses TypeScript, so all tasks use TypeScript, Vitest and fast-check. Work proceeds from the shared schema and data changes, to Make it mine and the Family line, the Rewind slider, order alerts, the WhatsApp handoff, the landing page, and finally steering docs, credits and repository scans.

There are 8 top-level tasks (Requirement 17.10). Every test task is required and none is marked optional (Requirement 16.1). All 6 design properties have their own property-test sub-task, each with at least 100 iterations and tagged `Feature: landing-alerts-remix, Property N: <text>`. The name of the 1980s product is never written in any file. Tasks and tests refer to it as "1980s personal card software", and tests build the real name from string parts.

## Tasks

- [x] 1. Schema, migration and Alert_Ledger table
  - [x] 1.1 Extend the Stack schema, add the migration and the `alertLedger` table
    - In `src/schema/stack.ts`, make `forkedFrom` a chain: `{ name, version, from? }` with `from` of the same shape, up to 10 levels. Old-shape values stay valid.
    - Add optional `storefront.copyPermission` (boolean, default `false`) to `StorefrontSchema`. Make sure `publisher.ts` carries it unchanged in publish and update requests.
    - Bump `CURRENT_SCHEMA_VERSION` by one in `src/schema/migrations.ts` and add a migration step that changes no other field.
    - In `src/data/db.ts`, add an additive Dexie version with the `alertLedger` table (`orderId` primary key, indexed `shopId`, `raisedAt`), plus `src/alerts/alertLedgerRepo.ts` as a thin wrapper.
    - Keep `forkedFrom` in Backup_Files and Share_Links.
    - _Requirements: 13.3, 14.3, 14.4, 14.7, 9.9, 11.13_
  - [x] 1.2 Write property test for the family chain round trip
    - **Property 5: Family chain round trip**
    - File: `src/schema/stack.forkedFrom.property.test.ts`. Generate chains of 1 to 10 levels. Assert equality after JSON serialize and `StackSchema` parse, after a Share_Link encode and decode, and after a Backup_File export and import.
    - Add unit tests for the old-shape `forkedFrom`, an 11-level chain being rejected, the migration of an older `schemaVersion`, and the `copyPermission` default of `false` for stored shops published before and after this feature.
    - **Validates: Requirements 14.3, 14.4, 14.7, 14.9, 13.3, 16.6**

- [x] 2. Make it mine, Copy_Permission and Family line
  - [x] 2.1 Implement `buildCopyStack`
    - Create `src/copy/makeItMine.ts`, a pure function that takes a `CopySource` (a decoded Share_Link Stack or a `Copy_Payload`) and returns a Stack.
    - Keep only structure and, for a Storefront, shop name, tagline, Theme_Id, currency and Products without `imageId`. Set `storefront.whatsapp` to an empty string. Set `forkedFrom` to the source name and version and keep the source's chain up to 10 levels. Rename on a name collision.
    - Validate with `StackSchema` and throw before any write when validation fails.
    - Add `saveCopy` that calls the existing `saveStack` once, sets the Returning_Flag, and writes no Publication, no records and only the first `stackVersions` row. The Copy_Source is never changed.
    - _Requirements: 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 13.15, 13.16, 13.18_
  - [x] 2.2 Write property test for copies never containing private data
    - **Property 1: Copies never contain private data**
    - File: `src/copy/makeItMine.property.test.ts`. Generate Copy_Sources with random records, Orders, bills, Owner_Tokens, slugs, Publications, Shop_Numbers, phone numbers, customer names and Image_Ids. Assert that the serialized Copy_Stack and every IndexedDB row written by `saveCopy` (fake-indexeddb) contain none of those values. Assert that the source is unchanged.
    - **Validates: Requirements 13.8, 13.9, 13.10, 13.11, 13.19, 16.2**
  - [x] 2.3 Add the Make it mine screens, Copy_Permission switch and Family_Line
    - Update `SharePreviewCard.tsx` to show "Make it mine" using `buildCopyStack` and `saveCopy`, the same code path as "Add to My Apps".
    - Create `CopyLinkScreen.tsx`. It shows what is and is not copied, creates the copy only after confirmation, and tells the visitor that it is a private copy. For a Published_Shop it makes one `GET /storefronts/:slug/copy` request. Show a short "copy not allowed" message on a 403.
    - Show a "Make it mine" link on the Customer_Page only when `copyPermission` is true.
    - Add the switch "Let others make a private copy of this shop" (default off) to the publish summary. Add the note that turning it off takes effect after the next Publish update and that existing copies stay with their makers.
    - Create `src/ui/FamilyLine.tsx` as plain text, direct source plus at most three ancestors and "and N more". Show it on `HomeDashboard.tsx` and the Stack screen header. Hide it on `CustomerPage.tsx` and `TrackingPage.tsx`. It holds no slug, token, link or contact detail.
    - _Requirements: 13.1, 13.2, 13.4, 13.6, 13.7, 13.14, 13.15, 13.17, 14.1, 14.2, 14.5, 14.6, 14.8_
  - [x] 2.4 Add the backend copy route and Local_Dev_API support
    - In `infra/handler.ts`, add a `copy` read route that returns a 403 "copy not allowed" with no payload when `copyPermission` is not true, and otherwise returns only the Copy_Payload fields (no Image_Ids, no Shop_Number, no Orders). Update `infra/template.yaml` for the route.
    - Mirror the same behaviour in the Local_Dev_API (`infra/server/ddbAdapter.ts` and the local mirror in `src/`).
    - _Requirements: 13.5, 13.8, 13.17, 11.14_
  - [x] 2.5 Write unit and render tests for copy and Family_Line
    - Test the copy route 403 with copy off and the payload shape with copy on, the confirmation step before any write, the schema-failure path saving nothing, the name-collision rename, the Family_Line text for 1, 3 and 5 ancestors, plain-text rendering of an HTML-looking name, and that `CustomerPage` and `TrackingPage` render no Family_Line and no editing control.
    - _Requirements: 13.5, 13.7, 13.13, 13.14, 14.2, 14.5, 14.8, 16.7, 16.8_

- [x] 3. Rewind slider over version history
  - [x] 3.1 Extract `buildVersionSnapshot` from `restoreToVersion`
    - In `src/data/versionHistory.ts`, move the inverse-patch folding into the pure `buildVersionSnapshot(stack, versions, targetVersionId)` and have `restoreToVersion` call it, so preview and restore share one code path. Keep the single IndexedDB transaction, the added restore version row with its inverse, and the kept forward history. Leave records, Orders, the Publication and the Image_Store unchanged.
    - _Requirements: 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.11_
  - [x] 3.2 Write property test for Rewind exact restore and round trip
    - **Property 2: Rewind exact restore and round trip**
    - File: `src/data/versionHistory.property.test.ts` (extended). Generate random Stacks and random valid patch sequences. Assert that after `restoreToVersion(i)` the stored Stack deeply equals `buildVersionSnapshot(i)`. Assert that restoring to i and then to the step that was newest before the first restore leaves the stored Stack deeply equal to the original. Assert that records and Publication rows are unchanged.
    - **Validates: Requirements 15.5, 15.8, 15.15, 15.16, 16.3**
  - [x] 3.3 Build the Rewind_Slider in the version history sheet
    - Create `src/ui/RewindSlider.tsx` as a native `input[type=range]` with one step per saved version plus the current Stack at the right end, `aria-valuetext` with the step's time and patch summary, arrow, Home and End keys, a 44 px tap target, a visible focus outline and no overflow at 320 px.
    - Update `VersionHistorySheet.tsx` to show a read-only Rewind_Preview from `buildVersionSnapshot` within 200 ms, a "Restore this version" button that calls `restoreToVersion`, the disabled slider with "nothing to rewind" for an empty history, a short failure message that changes nothing, and no transition under Reduced_Motion. A missing `Image_Row` shows the Product's emoji.
    - _Requirements: 15.1, 15.2, 15.3, 15.5, 15.9, 15.10, 15.12, 15.13, 15.14_
  - [x] 3.4 Write unit and render tests for Rewind
    - Test the step count and order, `aria-valuetext`, keyboard operation, the disabled empty state, the preview changing no stored row, a failed transaction leaving the Stack and every version row unchanged, the missing Image_Row emoji fallback, and Undo undoing a Rewind.
    - _Requirements: 15.1, 15.2, 15.3, 15.7, 15.9, 15.10, 15.12, 16.7_

- [x] 4. Alert_Center core and multi-shop polling
  - [x] 4.1 Implement the pure alert reducer and ledger writes
    - Create `src/alerts/alertCenter.ts` with `reduceOrdersToAlerts(ledger, orders)` returning `{ toRaise, ledgerAdditions }`. An order raises an alert only when its status is new, it is not in the Alert_Ledger and it was not in the shop's first snapshot. First-snapshot orders count only in the Alert_Badge.
    - Add the side-effect shell that writes the ledger rows before any Alert_Channel runs, computes the Alert_Badge (new orders summed over all Published_Shops), drops a shop's orders from the badge on unpublish, and logs only counts and error codes.
    - _Requirements: 9.1, 9.2, 9.5, 9.9, 9.10, 9.11, 9.12, 9.14_
  - [x] 4.2 Write property test for one order, one alert
    - **Property 3: One order, one alert**
    - File: `src/alerts/alertCenter.property.test.ts`. Generate poll sequences with repeated, reordered and overlapping Orders across several shops, and two simulated tabs sharing one Alert_Ledger (fake-indexeddb). Assert that each Order_Id raises exactly one Order_Alert, including after a simulated reload.
    - **Validates: Requirements 9.5, 9.10, 9.15, 11.13, 16.4**
  - [x] 4.3 Implement multi-shop polling with leader election
    - Create `src/alerts/multiShopPoller.ts`. It starts one existing `startOrdersPoller` per Published_Shop and none for a stack without a Publication, and runs in one place so two screens never poll one shop. The open Orders_Inbox shop polls every 5 s. Other shops poll every 10 s with 3 or fewer shops and every 30 s with more. Add up to 10 percent jitter, at least 500 ms between first requests and at most two requests in flight.
    - Reuse `nextPollDelayMs` for hidden-state doubling up to 5 minutes, failure doubling, offline pause and return to the visible interval within 1 s. An Unauthorized answer stops only that shop and shows the existing re-publish message.
    - Add a leader lock (Web Locks API with a `localStorage` lease fallback) so one tab polls and others read results from IndexedDB. Move `OrdersInbox` to read from the shared poller.
    - In `infra/handler.ts` and the Local_Dev_API, make a poll with a Poll_Cursor and no changes return an empty `orders` list without reading Order items. Make no other background network request.
    - _Requirements: 9.1, 9.12, 9.13, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 11.13, 11.14, 11.15_
  - [x] 4.4 Write unit tests for polling
    - With fake timers and injected clocks, test the interval table for 3 versus 4 Published_Shops, the 5 s open-inbox interval, hidden-state doubling cap of 5 minutes, failure backoff of one shop only, the offline pause and resume, the Unauthorized stop of one shop, the 500 ms spread, the two-request cap, the single-tab leader election with the Web Locks API and with the lease fallback, the empty answer for an unchanged cursor in the handler and Local_Dev_API, and that a stack with no Publication is never polled.
    - _Requirements: 11.1, 11.3, 11.4, 11.5, 11.7, 11.8, 11.9, 11.12, 11.14, 16.7_

- [x] 5. Alert channels, settings and badge UI
  - [x] 5.1 Implement alert channels, the settings panel and the badge
    - Create `src/alerts/channels/toast.ts`, `sound.ts`, `vibration.ts` and `notification.ts`, each a thin browser-API wrapper called from the alert shell. Toast: shop name, customer name, item count and total, an "open Orders_Inbox" button, `role="status"`, 8 s timeout, stays while focused, at most three stacked with further orders merged into a count. Sound: one original open-licensed file, at most one per 2 s. Vibration: once, at most 400 ms, option hidden when the API is absent. System notification: only when permission is granted and the app is hidden, with shop name and item count only, `tag` set to the Order_Id, tap focuses the window and opens that shop's Orders_Inbox.
    - Create `AlertSettingsPanel.tsx` and `OrderAlertToast.tsx`, with the panel reachable from the More_Menu and the Home_Screen. All switches default off, have 44 px targets and text labels, show the exact Open_App_Notice, repeat it in the confirming Toast, play a preview on turning sound on, ask for notification permission only on that tap, keep the switch off with one explanatory sentence on denial or no API, and show it off after permission is revoked. Store the settings in the `settings` table only. Register no push subscription.
    - Show the Alert_Badge on every app screen except the Landing_Page and set the document title to `(n) Pocket Stacks`, restoring `Pocket Stacks` at zero. Start the Alert_Center and poller once from the app shell.
    - Add the sound file and its entry to `CREDITS.md`.
    - _Requirements: 9.2, 9.3, 9.4, 9.6, 9.7, 9.8, 9.13, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13, 10.14, 10.15, 10.16, 10.17, 10.18, 17.7_
  - [x] 5.2 Write unit and render tests for alerts
    - Test the all-off defaults, the exact Open_App_Notice text, vibration option hidden without the API, the switch staying off after a denied or missing permission, the switch showing off after revocation, the permission request happening only on tap, no notification while visible, notification content holding no customer name, phone, address or note, the `tag` being the Order_Id, the one-sound-per-2-s limit, the Toast timeout, focus hold and the three-Toast merge, the title count set and restored, logs holding only counts and codes, and that no push subscription is ever registered.
    - _Requirements: 9.3, 9.4, 9.7, 9.8, 9.14, 10.2, 10.3, 10.6, 10.8, 10.10, 10.11, 10.13, 10.14, 10.15, 10.16, 16.7_

- [x] 6. WhatsApp handoff on the order confirmation
  - [x] 6.1 Implement `buildOrderSummaryText` and the handoff link
    - Create `src/share/orderSummaryText.ts`, a pure function that imports only from `src/schema/` and `src/storefront/theme` types. It outputs shop name, customer name, one line per Product with quantity and line total, the total with currency and a closing sentence. It includes phone, address and note only when the customer typed them. It never includes the Order_Id, Client_Request_Id, slug, tracking link, tokens or Image_Id. It is at most 1,000 characters, shortening product lines and ending with the count of omitted lines.
    - Update `OrderConfirmation` to show "Tell the shop on WhatsApp" as a `https://wa.me/<digits>?text=<encoded>` link (`rel="noopener noreferrer"`, every part percent-encoded, opened only by tap, 44 px target, 4.5 to 1 contrast in all five Themes). Hide it when the Shop_Number has fewer than 5 digits. Add the note that the order is already placed. Keep the tracking link and status unchanged and make no extra network request.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.14, 12.16_
  - [x] 6.2 Write property test for no secret ids in the WhatsApp text
    - **Property 4: No secret ids in the WhatsApp text**
    - File: `src/share/orderSummaryText.property.test.ts`. Generate Orders and Storefronts with random Order_Ids, Client_Request_Ids, slugs and Image_Ids. Assert that the text contains none of them and is at most 1,000 characters.
    - **Validates: Requirements 12.4, 12.6, 12.15, 16.5**
  - [x] 6.3 Write unit and render tests for the handoff
    - Test the link format and digit reduction, percent-encoding of special characters and emoji, truncation with the omitted-lines count, optional fields appearing only when typed, hiding for a missing or short number, the unchanged tracking display, the 44 px target and contrast in every Theme, and an import-purity test that fails if `orderSummaryText.ts` imports from `src/ui/`, `src/data/`, `src/ai/` or the Publisher.
    - _Requirements: 12.2, 12.5, 12.6, 12.9, 12.10, 12.12, 12.14, 12.16, 16.7_

- [x] 7. Modern landing page
  - [x] 7.1 Build the landing page shell, header, hero and content sections
    - Create `src/landing/page/` with `LandingPage.tsx` (lazy-loaded as its own chunk, skip link first, section order Header, Hero, Theme_Showcase, Gallery, how it works, why, Story, privacy, footer), `Header.tsx` (sticky, with logo and the three links, scrolling and moving focus to the section heading, "Open my apps" setting the Returning_Flag), `Hero.tsx` (the only `h1`, Build_Box with label, placeholder, send, microphone only when speech recognition exists, at least four chips that fill the box without sending, offline message, retry on AI failure keeping the text), `HowItWorks.tsx`, `WhySection.tsx`, `StorySection.tsx` (at most 80 words, generic wording only), `PrivacySection.tsx` (at most 40 words plus the alerts-need-the-app-open statement) and `Footer.tsx` (GitHub link from one named constant with `rel="noopener noreferrer"`, licence name, Credits link).
    - Reuse the existing Gallery, Returning_Flag and `chooseScreen` routing unchanged. Add a full-colour stylesheet with CSS custom properties, a self-hosted open-licensed font, the Pixel_Font only in the logo and accents of at most 24 px, 16 px body text, 44 px targets, visible focus outlines, a layout without horizontal scroll from 320 to 1920 px, side-by-side Hero from 900 px and a Reduced_Motion rule that zeroes durations and disables smooth scrolling. Make no network request on load and load nothing from another origin.
    - Add the font to `CREDITS.md`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 17.7_
  - [x] 7.2 Build the phone mockup and the theme showcase
    - Create `PhoneMockup.tsx` and `phoneMockupStory.ts` as inline SVG or HTML and CSS. It plays four scenes (typed sentence, cards, shop, order arrives with a badge) animating only `transform` and `opacity`, loops with a pause of at least 2 s, pauses on `visibilitychange` and `IntersectionObserver`, shows one static combined scene under Reduced_Motion, uses `role="img"` with a one-sentence `aria-label` and hides animated children. It uses only original text and emoji.
    - Create `ThemeShowcase.tsx`. It renders the existing Customer_Page_Components view-only with a photo-free demo Storefront from a Starter_Stack, offers a single-choice group of the five Themes (display names "Classic 1-bit", "Modern Clean", "Warm Café", "Bold Street", "Dark Pro") that works with touch, mouse and keyboard, starts on `modern`, redraws within 200 ms with no network request, scopes the Theme's CSS variables to its own container, loads a Theme's font files only on first selection and fits 320 px.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 8.1, 8.2_
  - [x] 7.3 Write property test for theme showcase content invariance
    - **Property 6: Theme showcase content invariance**
    - File: `src/landing/page/themeShowcase.property.test.ts`. Generate demo Storefronts with random Product names, prices and taglines. For each of the five Theme ids, render `ThemeShowcase` and assert the same demo text, Products and prices appear regardless of the selected Theme.
    - **Validates: Requirements 5.11**
  - [x] 7.4 Write unit and render tests for the landing page
    - Test the section order and the single `h1`, a landmark and `h2` for every section, the skip link being the first focusable element, the Header links moving focus, the computed contrast of every palette pair against 4.5 to 1 (text) and 3 to 1 (large text, borders, focus, icons) failing below the limit, the Reduced_Motion rule, the Phone_Mockup static scene, aria attributes and pause behaviour, the Build_Box states (empty disabled, chip fills without sending, no microphone without the API, offline message, retry keeping text), the Gallery one-tap install without a duplicate, the Returning_Flag routing, no network request on load, and that `ThemeShowcase` uses the real Customer_Page_Components (import and usage assertion, not a markup copy) and the existing `modern` start.
    - _Requirements: 1.2, 1.8, 1.9, 3.5, 3.7, 3.8, 3.9, 4.7, 4.8, 5.1, 5.5, 6.2, 7.1, 7.2, 8.2, 8.3, 8.4, 8.5, 8.9, 16.7, 16.8_

- [x] 8. Steering docs, credits, source scans and final check
  - [x] 8.1 Update the steering docs
    - `.kiro/steering/retro-style.md`: the Landing_Page leaves its scope. Say it is full colour and uses the Pixel_Font only for the logo and small accents.
    - `.kiro/steering/product.md`: add the modern landing page, order alerts, the WhatsApp_Handoff, Make_It_Mine and the Rewind_Slider to the must-ship list. Extend the golden rule so the Orders_Poller may run for every Published_Shop and state that alerts need the app open.
    - `.kiro/steering/security.md`: add the alert rules (no customer data in notifications or logs, permission asked only on a tap, no push subscription), the WhatsApp_Handoff rules (no secret ids, the customer sends the message) and the Make_It_Mine rules (structure and products only, Copy_Permission off by default, never records, Orders, Owner_Token, slug or Shop_Number).
    - `.kiro/steering/stack-schema.md`: add the `forkedFrom` chain, the Copy_Permission field, the new `schemaVersion` and the Rewind rule that a restore adds a version and keeps forward history.
    - `.kiro/steering/tech.md`: add the Alert_Ledger table, the new folders (`src/landing/page/`, `src/alerts/`, `src/copy/`) and the poll interval rules.
    - `.kiro/steering/storefront-themes.md`: state that the Theme_Showcase and the WhatsApp_Handoff use the same Theme_Registry and Customer_Page_Components.
    - Refer to the 1980s product only as "1980s personal card software" and do not add `.kiro/` to `.gitignore`.
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.8, 17.9_
  - [x] 8.2 Complete `CREDITS.md`
    - Make sure every new font, icon, illustration and sound added by this spec has a row with its source and open licence.
    - _Requirements: 17.7_
  - [x] 8.3 Write the source scan and credits tests
    - Extend `sourceScans.test.ts`. Fail on any `http://` or `https://` address in `src=`, a stylesheet `href=`, `url(` or `@import` apart from `wa.me`, the GitHub constant and the configured API hosts. Fail on the name of the 1980s product, built from string parts so the literal never appears in the repository. Cover Requirements 2.7, 2.8, 4.3 and 6.7: no stock photo, invented review, testimonial or statistic, no claim of user count, rating, price saving or speed figure, and no real person, phone number or business name in the Phone_Mockup.
    - Add a test that every font, sound and icon file shipped by this spec has a `CREDITS.md` row, and that the Content_Security_Policy from `buildCsp` is unchanged for scripts, fonts and styles.
    - _Requirements: 2.7, 2.8, 4.3, 6.7, 6.10, 8.12, 16.9, 17.7, 17.8_
  - [-] 8.4 Final checkpoint - Ensure all tests pass
    - Run the full test command with the lint and type checks. Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 16.10_

## Notes

- Every test sub-task is required. No sub-task is marked optional.
- Each task references specific requirements for traceability.
- Property tests validate the six correctness properties from the design, each in its own sub-task.
- Unit and render tests validate examples, edge cases and the deterministic checks that PBT does not suit.
- Existing code is reused as the design states: `restoreToVersion`, `startOrdersPoller`, `nextPollDelayMs`, `saveStack`, the Share_Link import, the Customer_Page_Components and the Gallery.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1", "4.1", "6.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4", "3.2", "3.3", "4.2", "6.2", "7.1"] },
    { "id": 3, "tasks": ["2.5", "3.4", "4.3", "6.3", "7.2"] },
    { "id": 4, "tasks": ["4.4", "5.1", "7.3", "7.4"] },
    { "id": 5, "tasks": ["5.2", "8.1", "8.2"] },
    { "id": 6, "tasks": ["8.3"] },
    { "id": 7, "tasks": ["8.4"] }
  ]
}
```
