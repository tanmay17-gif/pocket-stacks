# Implementation Plan: landing-themes-photos

## Overview

The design uses TypeScript, so all tasks use TypeScript, Vitest and fast-check. Work proceeds from shared foundations (schema, theme registry, photo pipeline and store) to the server image endpoints, then the publisher and AI changes, the customer and owner UI, the landing page, the bottom bar, and finally steering, credits and repository scans.

Every task includes tests, and no task is optional. All 13 properties from the requirements document and all 25 design properties have their own property-test sub-task, each at least 100 iterations and tagged `Feature: landing-themes-photos, Property N`. The retired product name from Requirement 18.9 is never written in any file. Sub-tasks refer to it as "the retired product name" and tests build it from parts.

## Tasks

- [x] 1. Schema, migration and five-theme registry
  - [x] 1.1 Add `imageId`, bump schema version, write the migration and rewrite the Theme_Registry
    - In `src/schema/stack.ts`, add optional `Product.imageId` with the regex `^[A-Za-z0-9_-]{22,64}$`. Keep `themeId` as a non-empty string of at most 100 characters.
    - In `src/schema/migrations.ts`, set `CURRENT_SCHEMA_VERSION` to 3 and add `migrateThemeIdToCanonical` as step 2, using `Object.hasOwn` against `LEGACY_THEME_MAP`.
    - Rewrite `src/storefront/theme/themes.ts` with `CANONICAL_THEME_IDS`, `THEME_REGISTRY`, `LEGACY_THEME_MAP`, `FALLBACK_THEME_ID`, `resolveCanonicalThemeId`, `resolveTheme` and `applyTheme`. The `layout` and `headerStyle` fields are placeholders until 1.4.
    - Update every importer of the old `THEMES`, `DEFAULT_THEME_ID` and `resolveThemeId` exports (`CustomerPage.tsx`, `ThemePreview.tsx`, `ShopEditor.tsx`) so the project compiles.
    - _Requirements: 4.1, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.11, 10.3, 10.4_

  - [x] 1.2 Write property test for theme resolution
    - **Property 1: Theme resolution is total**
    - Use `fc.string()` plus the adversarial keys `__proto__`, `constructor`, `toString`, `hasOwnProperty` and the empty string. Assert the three legacy mappings.
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

  - [x] 1.3 Write property tests for migration, imageId boundary and storefront round trip
    - **Property 6: Schema migration preserves data apart from themeId and schemaVersion**
    - **Property 11: Product imageId schema accept/reject boundary**
    - Add the storefront round-trip property (requirements property 13). Generate valid Storefronts with `imageId` and canonical theme ids. Serializing then parsing yields an equivalent Storefront.
    - Add unit tests for the migration of a v1 stack with no storefront and for a stored legacy id.
    - **Validates: Requirements 6.6, 6.8, 6.9, 6.10, 10.3, 10.4**

  - [x] 1.4 Complete the five theme definitions, fonts and contrast checks
    - Fill in all five themes in `themes.ts` with the same CSS variable names, distinct primary colours, at least one `grid` and one `list` layout, and at least three header styles.
    - The Classic theme uses the literal values from `retro-style.md`: black and white, 2px borders, square cards, a hard offset shadow without blur, and the Silkscreen heading font.
    - Add `@fontsource/*` Latin-subset dependencies. List each theme's `fontFiles` as dynamic imports so only the resolved theme's fonts load.
    - Use `font-display: swap`. Set durations at or below 300 ms.
    - Write an exhaustive unit test over the five themes. It checks display names, variable-name parity, layout and header diversity, distinct primaries, the Classic literals, and a WCAG contrast calculator over all required pairs from Requirements 5.1 to 5.3 (it fails below the limit). It also checks that no font family is missing from the CREDITS rows (completed in 8.2) and that no theme uses a non-local font origin.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.10, 4.11, 4.12, 5.1, 5.2, 5.3, 5.4, 5.8, 17.2, 17.3_

- [x] 2. On-device photo pipeline, image store, backup and sharing
  - [x] 2.1 Implement photo constants, magic-byte helpers and the pipeline
    - Create `src/photos/constants.ts` with `MAX_SIDE_PX` (600), `MIN_SIDE_PX` (160), `MAX_PHOTO_BYTES` (40,960), `MAX_SOURCE_BYTES` (15 MB) and `PHOTO_MIME_TYPES`.
    - Create `src/photos/magicBytes.ts` with `sniffMimeType` and `matchesMagicBytes` for JPEG and WebP.
    - Create `src/photos/pipeline.ts` with `processPicture` and a cached WebP-support check. It rejects oversized sources before decoding, decodes with `createImageBitmap` and `imageOrientation: 'from-image'`, scales without upscaling, and re-encodes. It steps quality 0.8, 0.6, 0.4, 0.2, then halves the size, down to 160 px. It returns the typed errors `not_an_image`, `too_large_source` and `could_not_fit`, and makes no network call.
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.16_

  - [x] 2.2 Write property tests for the pipeline
    - **Property 9: Photo pipeline output invariant**
    - **Property 10: Photo pipeline rejects invalid or oversized sources before decoding**
    - Add unit tests for the WebP-to-JPEG fallback, for orientation, and for a source file at exactly 15 MB.
    - **Validates: Requirements 9.4, 9.7, 9.8, 9.9, 9.10, 9.11, 9.17**

  - [x] 2.3 Add the `images` Dexie table and image store
    - In `src/data/db.ts`, add `this.version(3).stores({ images: '&id, stackId' })` and the typed table.
    - Create `src/photos/imageStore.ts` with `saveImage` (Image_Id from 16 bytes of Web_Crypto, base64url), `getImage`, `deleteImagesForStack` and `garbageCollectUnreferencedImages`. Garbage collection scans the current stack and every `stackVersions` patch and inverse patch.
    - Call garbage collection from `src/data/versionHistory.ts` after patch apply, Undo and redo.
    - Delete a stack's photos when the stack is deleted. Catch quota errors, keep the previous state and return a typed error.
    - Write unit tests for the v2 to v3 upgrade (existing tables unchanged), the Image_Id format, stack deletion and the quota-exceeded path.
    - _Requirements: 10.1, 10.2, 10.5, 10.6, 10.7, 10.8, 10.15_

  - [x] 2.4 Write property test for Image_Row lifetime
    - **Property 12: Image_Row lifetime matches reachability from saved versions**
    - Generate sequences of patch, Undo and redo operations over a small product and imageId universe.
    - **Validates: Requirements 10.6, 10.7**

  - [x] 2.5 Extend backup and sharing for photos
    - In `src/data/backup.ts`, add `images?` to `BackupFileSchema`. Export only the rows that included stacks reference, with base64 blobs. Restore validates each row with Zod, the size limit and magic bytes before the single transaction, and rejects the whole file if any row fails. Backups from before this feature restore with no rows and no error.
    - Make the share, order-form and fork paths drop every `imageId` and photo. Ensure `uploadedImageIds` stays in `PublicationRow`, not in the Stack.
    - Write unit tests for old-backup restore, restore atomicity and the share, order-form and fork payloads.
    - _Requirements: 10.9, 10.10, 10.11, 10.13, 10.14_

  - [x] 2.6 Write property tests for backup and sharing
    - **Property 13: Backup round trip for Image_Rows**
    - **Property 14: Backup restore rejects a file with any malformed Image_Row**
    - **Property 15: Share links, order forms and forks exclude every imageId and photo**
    - **Validates: Requirements 10.10, 10.12, 10.13**

- [x] 3. Storefront_API image endpoints, adapters, CSP and SAM
  - [x] 3.1 Implement the shared image service and adapter contract
    - Add `putImageItem`, `getImageItem`, `deleteImageItem`, `countImageItems` and `deleteAllImageItems` to `src/storefront/server/adapter.ts` and the Memory_Adapter.
    - Create `src/storefront/server/images.ts` with `putImage`, `deleteImage` and `getImage`. `putImage` runs these checks in order:
      1. Slug and imageId schemas.
      2. Rate limits, with `DEFAULT_IMAGE_IP_LIMIT` at 30 per 600 s and `DEFAULT_IMAGE_SHOP_LIMIT` at 60 per 600 s.
      3. Raw-byte size.
      4. Content-Type.
      5. Magic bytes.
      6. Constant-time owner-token check, answered with an identical 401.
      7. The 50-photo cap.
    - `getImage` handles ETag (SHA-256), 304, the cache, nosniff and inline headers, and 404 with `no-store` for a missing or closed shop. `deleteImage` succeeds when the item is missing.
    - Extend `unpublish` in `service.ts` to call `deleteAllImageItems`. It returns a retryable error on failure while the shop stays closed.
    - Use the constants from `src/photos/constants.ts`. Log only the route template, status, error code and counts.
    - Validate every JSON response with Zod.
    - _Requirements: 12.1, 12.2, 12.3, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.14, 12.15, 12.16, 12.17, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.13, 13.14_

  - [x] 3.2 Write property and contract tests for the image service
    - **Property 18: Wrong Owner_Token always rejects an Image_Endpoint write**
    - **Property 19: Magic-byte, content-type and size gating on image storage**
    - **Property 20: 50-photo-per-shop cap is exact**
    - **Property 21: Image rate limiting threshold**
    - **Property 22: Unpublished or missing photos are never readable**
    - **Property 23: Unpublish deletes every Image_Item and is safe to repeat**
    - **Property 24: Upload round trip**
    - Write the shared adapter contract suite (run against Memory_Adapter now and the Dynamo adapter in 3.3). Add unit tests for the 304 and 404 paths, header values, idempotent PUT and DELETE, delete-failure on unpublish, and the log-field scan.
    - **Validates: Requirements 12.2, 12.3, 12.4, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.14, 12.15, 12.18, 12.19, 13.3, 13.5, 13.6, 13.7, 13.8, 13.15**

  - [x] 3.3 Wire DynamoDB, Lambda routes and the SAM template
    - Implement the image methods in `infra/server/ddbAdapter.ts` with `sk = IMAGE#<imageId>` and a Binary attribute in the same table.
    - Add the `PUT`, `DELETE` and `GET /storefronts/:slug/images/:imageId` routes in `infra/storefrontHandler.ts`. Decode base64 request bodies and base64-encode binary GET responses with `isBase64Encoded`.
    - In `infra/template.yaml`, add only `dynamodb:DeleteItem`, scoped to the table. Keep CORS, the proxy route and the Gemini handling unchanged.
    - Write unit tests for binary encoding, the route table, and a template inspection of the IAM, CORS and route entries. Run the contract suite against `DdbAdapter` with a mocked client.
    - _Requirements: 12.18, 14.9, 14.10, 14.11, 14.12, 14.13, 14.14_

  - [x] 3.4 Update the Local_Dev_API and the Content_Security_Policy
    - In `src/storefront/localDevApi.ts`, implement the image adapter methods over `localStorage` as base64. Route through the shared `images.ts` module. Turn a quota error into the limit-error response and keep the prior state. Serve photos as `blob:` or `data:` addresses.
    - In `vite.config.ts` `buildCsp`, set `img-src` to `'self'`, `data:`, `blob:` and the API origin only when configured. Keep `script-src 'self'` and `font-src 'self'`, with no `unsafe-eval`.
    - Write tests for CSP with and without an API URL, persistence across a simulated reload and a second tab, the quota failure, and the shared import of `images.ts`.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8_

  - [x] 3.5 Checkpoint - Ensure all tests pass
    - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Publisher photo upload and AI theme integration
  - [x] 4.1 Add photo upload to the Publisher
    - In `src/storefront/publisher.ts`, add `photosInUse` (counts unavailable products), `PublishSummary.photosInUsePreview` and `photoNotice`, and `uploadPhotosInUse`. The upload sends the blob's Content-Type with the Owner_Token, with at most three in flight. It skips missing rows, counts per-item failures, and stops on a 401 with `UnauthorizedError`.
    - `confirmPublish` and `confirmUpdate` upload only after confirmation and before the update. `confirmUpdate` then deletes server photos no longer referenced. A republish after unpublish re-uploads every photo.
    - Add `uploadedImageIds?` to `PublicationRow` and its schema in `publicationStore.ts`.
    - Write unit tests for no upload before confirm, the Content-Type, partial failure keeping the shop published, 401 handling, skip-on-missing-row, and the republish case.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 11.13, 13.10_

  - [x] 4.2 Write property tests for upload set and concurrency
    - **Property 16: Upload set equals referenced-minus-already-uploaded**
    - **Property 17: Upload concurrency bound**
    - **Validates: Requirements 11.4, 11.5, 11.7, 11.8, 11.11, 11.13, 11.14**

  - [x] 4.3 Update the publish sheet UI
    - In `PublishSheet.tsx`, show the photo count with thumbnails and the fixed public-and-removed notice. Show "N photos could not be sent" with a "Try again" action that re-runs `uploadPhotosInUse`. Reuse the existing unauthorized message.
    - Write render tests for the summary, the failure count, the retry and the unauthorized path.
    - _Requirements: 11.1, 11.2, 11.9, 11.10_

  - [x] 4.4 Extend the AI prompt, sanitiser and confirmation messages
    - In `infra/promptFormat.ts`, list the five canonical ids with a one-line use each. Instruct the AI that it never sees or returns `imageId`, and build the AI request from a shape with no `imageId`.
    - In `src/ai/sanitize.ts`, make `fixStorefront` apply `resolveCanonicalThemeId` to `themeId` in create, patch, previous and inverse. It restores the existing `imageId` for products with unchanged ids and drops invented ones.
    - In `src/ai/messages.ts`, name the new theme in the confirmation message.
    - Write unit tests for the prompt text, the payload scan (no `imageId`, photo or records), a theme-only patch changing only `themeId`, and the confirmation for each of the five themes.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10_

  - [x] 4.5 Write property tests for AI sanitising
    - **Property 7: AI theme sanitising always yields a canonical id, and theme-only edits round-trip under Undo**
    - **Property 8: AI output never overrides an existing product's imageId**
    - **Validates: Requirements 8.3, 8.4, 8.5, 8.6, 8.8, 8.10**

- [x] 5. Themed customer page, theme picker, preview and product photos in SHOP
  - [x] 5.1 Refactor the Customer_Page and Tracking_Page for themes and photos
    - Apply CSS variables, layout and header style from the resolved theme. Dynamic-import only that theme's font files. Remove literal style values outside the registry.
    - Never use the theme id in CSS strings, class names, selectors or URLs. Ignore every query parameter except `s` and `o`.
    - Render each photo from the API base URL, slug and imageId (or the local-dev `blob:`/`data:` address). Set explicit width and height, lazy loading and `alt` equal to the product name. On error or a missing id, fall back to the emoji or a neutral placeholder.
    - Enforce 44 px targets, 16 px text, a visible focus outline, text-plus-colour status, animation at or below 300 ms, and zero durations under `prefers-reduced-motion`. Render the final state when a duration is zero.
    - Render all text as plain text. Expose no owner control and no read from `publications`, `stacks` or `images`.
    - _Requirements: 4.7, 4.8, 4.9, 4.13, 4.14, 4.15, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 9.14, 13.11, 13.12, 15.1, 15.2, 15.3, 15.4, 15.8, 15.9_

  - [x] 5.2 Write property test and scan tests for the Customer_Page
    - **Property 5: Theme content invariance**
    - **Property 25: Photo-absence fallback is universal**
    - Write a source-scan test (the Customer_Bundle imports nothing from `src/ui/`, `src/data/`, `src/ai/`, the photo pipeline, the Theme_Picker or the Publisher; no literal style values; no theme id in CSS strings).
    - Write render tests for the absence of owner controls (including a render with the owner's data present), the query-parameter rule, GET and POST only, 320 px layout under all five themes, grid with at least two cards per row at 360 px, list rows, the reduced-motion durations, and the `alt` text.
    - **Validates: Requirements 4.7, 4.9, 4.13, 4.14, 4.15, 4.16, 5.5, 5.9, 9.14, 10.14, 13.12, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9**

  - [x] 5.3 Build the Theme_Picker, Theme_Preview and ShopEditor theme wiring
    - Create `src/ui/ThemePicker.tsx` as a radiogroup of five options with names, swatches, 44 px targets and keyboard support. A legacy id shows the mapped option as selected.
    - Rebuild `ThemePreview.tsx` to render the real Customer_Page components with the unsaved draft and its photos. It applies theme variables on the preview container only and scrolls inside the sheet at 320 px.
    - In `ShopEditor.tsx`, include `themeId` in the single `setStorefront` patch and one Undo step. A close without saving keeps the saved theme. After saving a theme change for a published shop, show the notice that it goes live after the next Publish update.
    - Write render tests for these behaviours, for a preview redraw within 200 ms with no network call, and for variable scoping.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12_

  - [x] 5.4 Add the PhotoField to SHOP products
    - Create `src/ui/PhotoField.tsx` with "Take photo" and "Choose photo" controls at 44 px, a thumbnail, and "Remove photo". Remove clears the draft `imageId` only. The field calls `processPicture` then `saveImage`, and shows a short message for each typed error and for a storage-full error. A failure keeps the previous product state.
    - Use `PhotoField` in each product row of `ShopEditor.tsx`. Saving and publishing work with no photo.
    - Write render and unit tests for the controls, the three error messages, the storage-full path, the thumbnail and removal, no network call, and the photo-free save.
    - _Requirements: 9.1, 9.2, 9.8, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 10.15_

  - [x] 5.5 Write integration tests for the SHOP photo and theme flow
    - Test pick photo, preview, save, Undo, and publish summary, using fake IndexedDB and the Local_Dev_API. Include the unavailable-product photo case, an orphaned `imageId`, and the unsaved-close case.
    - _Requirements: 7.6, 9.12, 9.13, 10.14, 11.5_

- [x] 6. Landing page, returning flag and four-business gallery
  - [x] 6.1 Add Starter_Stacks, the Gallery and the Returning_Flag
    - Create `src/stacks/salon.json` and `src/stacks/grocery.json`: 4 to 12 available products each, a canonical theme, `INR`, empty `whatsapp`, no `imageId`, and original text and emoji only.
    - Create `src/landing/gallery.ts` with four entries. `openGalleryBusiness` uses a fixed Dexie id, reads before writing and is idempotent.
    - Create `src/landing/returningFlag.ts` with `hasReturningFlag`, `setReturningFlag` and `deviceLooksUsed`, stored in `settings` and sent nowhere. Restoring a backup keeps the flag consistent with the restored data.
    - Write unit tests: every Starter_Stack validates with `StackSchema`; a product count of 4 to 12; no phone number; no `imageId`; install failure message; and each trigger that sets the flag.
    - _Requirements: 2.2, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.11, 17.5, 17.7_

  - [x] 6.2 Write property test for gallery idempotence
    - **Property 4: Gallery open is idempotent**
    - Use a fresh fake IndexedDB per run. After N taps there is one stack row and no image rows.
    - **Validates: Requirements 3.8, 3.9, 3.10**

  - [x] 6.3 Build the Landing_Page and route between it and the Home_Screen
    - Create `src/ui/LandingPage.tsx` and `src/landing/speech.ts`. The page has the single h1 with the exact headline, the labelled Build_Box with placeholder and send button, an optional microphone button, at least four chips of at most 120 characters, the Gallery, three numbered steps, the privacy note (at most 30 words, with the on-phone, publish-only and no-account statements) and a "See my apps" link. Use the Classic_Style, with 44 px targets, 16 px text, 320 px layout and reduced-motion support.
    - Route in `App.tsx`: share and order-form links first, then the returning flag, then the Landing_Page or Home_Screen. Send goes through the existing create flow. Show the offline message in place of an AI error and keep the Gallery usable. Keep the chat box on the Home_Screen. Make no network request on load.
    - Write render tests for headline, labels, mic presence and absence, chip count and length, step text, privacy note, offline message, no network on mount, routing precedence and the Home_Screen layout for a returning user.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.14, 1.15, 1.16, 1.17, 1.19, 1.20, 1.21, 2.1, 2.3, 2.7, 3.2, 3.8, 3.11_

  - [x] 6.4 Write property tests for the Build_Box and chips
    - **Property 2: Example-chip send is a no-op fill**
    - **Property 3: Build_Box send-button enablement matches non-blank content**
    - **Validates: Requirements 1.7, 1.18**

- [x] 7. Bottom bar and More menu
  - [x] 7.1 Implement the BottomBar and More menu component
    - Create `src/ui/BottomBar.tsx`: a fixed single-row bar of Home, Edit, Shop, Orders (when a storefront exists) and More, with text labels, 44 px targets, a 320 px fit and the bottom safe-area inset. A numeric badge shows on Orders while the new-order count is above 0, and a dot shows on More when Orders is not on the bar. Edit shows a selected state in edit mode.
    - The More menu holds History, Share, Order form, Import and Publish (when a storefront exists). It sets `aria-expanded`, closes on outside tap, Escape or item choice and returns focus to More. Items are 44 px and keyboard usable. Under reduced motion it opens with no animation. It uses the Classic_Style.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 16.11, 16.12, 16.15, 16.16_

  - [x] 7.2 Integrate the bar into the Stack screen and check the Home action row
    - In `App.tsx`, replace the toolbar row with `<BottomBar>`. Place the Chat_Drawer above it, hide the drawer while any sheet is open, and add end-of-content padding for both. Make sure the Home_Screen action row keeps 44 px targets and fits 320 px.
    - _Requirements: 16.1, 16.13, 16.14, 16.17_

  - [x] 7.3 Write tests for the BottomBar and its integration
    - Cover the button set and order, 44 px and 320 px rules, safe-area padding, `aria-expanded`, the three close paths with focus return, the badge and dot rules, the selected Edit state, the chat position, hiding the chat while a sheet is open, and the reduced-motion rule.
    - _Requirements: 16.2, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 16.11, 16.12, 16.13, 16.14, 16.16, 16.17_

- [x] 8. Steering, README, credits, retired-name removal and repository scans
  - [x] 8.1 Update the steering documents
    - Update `.kiro/steering/retro-style.md`. Its scope is the Classic theme and the builder's own identity. State that other storefront themes are not bound by the retro palette. Extend its `fileMatchPattern` to the landing page, bottom bar, More menu and Classic theme definition.
    - Add `.kiro/steering/storefront-themes.md` with the five themes, the CSS variable contract, layout and header rules, the WCAG AA, 44 px and reduced-motion rules, the legacy mapping and the fallback.
    - Update `product.md` (must-ship list and the cloud exception for published photos), `security.md` (photo rules), `tech.md` (the `images` table, pipeline, fonts, folders, `img-src`) and `stack-schema.md` (`imageId`, canonical ids, legacy mapping, new schema version).
    - Keep the trademark, Apple artwork, Chicago, Geneva, icons and sounds prohibition worded without the retired product name.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.10_

  - [x] 8.2 Update README and CREDITS
    - Update `README.md` with the landing page, the five themes and optional product photos.
    - Update `CREDITS.md` with a row for each theme font (family, source, SIL OFL 1.1 or equivalent) and each drawn asset (licence `MIT`).
    - Make sure no stock photo, hot-linked asset or other-origin asset is added.
    - _Requirements: 17.1, 17.2, 17.6, 17.10, 18.8_

  - [x] 8.3 Remove the retired product name from the repository
    - Remove the name from every file outside `node_modules`, `dist` and `.git`, including `.kiro/steering/product.md` and `.kiro/hooks/repo-rules-check.kiro.hook`. Reword the hook so it still checks that no source file contains the name, without writing it. Write the name nowhere in any new or edited file.
    - Confirm `.gitignore` does not list `.kiro/`, and that `.kiro/specs/landing-themes-photos/` is tracked.
    - _Requirements: 18.9, 18.10, 18.11, 18.13_

  - [x] 8.4 Write repository scan tests
    - Write a name-scan test that builds the retired name from parts so the test file does not contain it, and walks the repository outside `node_modules`, `dist` and `.git`.
    - Extend the source-scan test to find no `http://` or `https://` address in `src=`, a stylesheet `href=`, `url(` or `@import` of built CSS, HTML or sources, apart from `wa.me` and the configured API URLs.
    - Write a CREDITS test that fails when a Theme_Registry font family has no row.
    - Write a steering-content test for the required phrases and the `fileMatchPattern` entries.
    - Write a test that `.gitignore` omits `.kiro` and that no stock photo file exists.
    - _Requirements: 17.4, 17.6, 17.8, 17.9, 18.1, 18.2, 18.3, 18.9, 18.12, 18.13_

  - [x] 8.5 Final checkpoint - Ensure all tests pass
    - Ensure all tests pass, ask the user if questions arise.

## Notes

- No task is optional. Every sub-task, including each property test, is required.
- Each property test uses fast-check with at least 100 iterations and the tag `Feature: landing-themes-photos, Property N`. The storefront round trip is covered in 1.3 and the theme contrast check is an exhaustive test in 1.4.
- Requirements 8.2 (a theme that suits the business) and 14.9 to 14.11 (IaC) have no checkable ground truth for a property. They are covered by example tests and template inspection.
- This workflow only creates the plan. To run it, open this file and click "Start task" next to a task.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "2.3"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "2.2", "2.4", "2.5", "3.1", "6.1", "7.1", "8.1"] },
    { "id": 2, "tasks": ["2.6", "3.2", "3.3", "3.4", "4.1", "4.4", "5.1", "6.3", "8.2"] },
    { "id": 3, "tasks": ["3.5", "4.2", "4.3", "4.5", "5.2", "5.3", "6.2", "6.4", "7.2"] },
    { "id": 4, "tasks": ["5.4", "7.3"] },
    { "id": 5, "tasks": ["5.5", "8.3"] },
    { "id": 6, "tasks": ["8.4"] },
    { "id": 7, "tasks": ["8.5"] }
  ]
}
```
