# Implementation Plan: Living Stack

## Overview

TypeScript, in the existing Vite and React app. Cut line: Task 2 (P1) and Task 3 (P2) must ship. Tasks 4 (P3), 5 (P4, theme by theme) and 6 (P5) can each be dropped without breaking the others. Drop order if time runs short: Task 6, then Task 5 theme by theme, then Task 4.

Rules for every sub-task:
- A sub-task edits only the files listed under "Owns". No two sub-tasks in the same wave share a file. Shared files (`App.tsx`, `src/schema/stack.ts`, `themes.ts`, `StorefrontView.tsx`, `customerPage.css`, `HomeDashboard.tsx`) have one owner per wave, in the order given by the wave graph.
- Never open `infra/.env`. Edit nothing outside `src/`, `infra/`, `.kiro/steering/` and `CREDITS.md`, apart from this spec folder. Do not edit `src/repoScans.test.ts`; it must pass unchanged.
- Property tests use fast-check with `numRuns` of at least 100 and carry the comment tag `Feature: living-stack, Property N: <text>`. There are exactly four properties. No test task is optional.
- No deploy, commit or push task exists. Do not deploy, commit or push.
- Add no runtime dependency, no backend route and no Content_Security_Policy change.

## Tasks

- [x] 1. Foundations: schema, Flip_Controller, Drawn_Pattern, photo limit
  - [x] 1.1 Add `coverImageId` and schema version 5
    - Owns: `src/schema/stack.ts`, `src/schema/migrations.ts`, `src/photos/stripPhotos.ts`
    - Add optional `coverImageId` (same Image_Id pattern as `imageId`) to Storefront; keep Product `emoji`
    - Set `CURRENT_SCHEMA_VERSION` to 5 with a stamp-only `MIGRATIONS[4]`
    - Export `IMAGE_KEYS = ['imageId', 'coverImageId'] as const` from `stripPhotos.ts`
    - _Requirements: 3.1, 3.2, 3.9, 4.1, 4.12, 9.5_
  - [x] 1.2 Implement the Flip_Controller
    - Owns: `src/flip/flipController.ts`, `src/flip/useFlip.ts`
    - Pure `flip`, `isFlipExempt`, `swipeDirection` (48 px, `|dx| > |dy|`); `useFlip` with arrow keys, swipe, edge taps, live region text "Card i of n", focus to the heading; `size` 0 returns 0
    - _Requirements: 1.3, 1.4, 1.5, 1.7, 1.10_
  - [x] 1.3 Implement the Drawn_Pattern
    - Owns: `src/art/drawnPattern.ts`, `src/art/DrawnPattern.tsx`
    - Pure `drawnPattern(seed, size)` returning a deterministic `PatternSpec`; SVG component with `aria-hidden`
    - _Requirements: 3.5, 3.6, 3.7, 9.8_
  - [x] 1.4 Raise the photo limit to 51
    - Owns: `src/storefront/server/images.ts`, `src/storefront/server/images.property.test.ts`
    - Set `MAX_IMAGES_PER_SHOP = 51`; change only the test title wording at the line using the constant
    - _Requirements: 4.9, 8.9_
  - [x] 1.5 Schema tests
    - Owns: `src/schema/migrations.test.ts`, `src/schema/stack.test.ts`, `src/schema/storefrontRoundTrip.property.test.ts`
    - Version 4 fixture migrates to 5 with no data change; `coverImageId` rejects URLs and `data:` strings; extend the round-trip generator with `coverImageId`, keep the emoji generator
    - _Requirements: 3.1, 3.2, 8.9, 9.5_
  - [x] 1.6 Property test for the Flip_Controller
    - Owns: `src/flip/flipController.property.test.ts`
    - **Property 1: Flip stays in range and inverts**
    - Sizes 1 to 50, any start index and any flip sequence stay in 0 to n-1; next then previous (and the reverse) returns the same index. Tag: `Feature: living-stack, Property 1: Flip stays in range and inverts`. `numRuns` at least 100
    - **Validates: Requirements 1.3, 1.4, 6.3, 7.5**
  - [x] 1.7 Unit tests for `useFlip` and Drawn_Pattern
    - Owns: `src/flip/useFlip.test.ts`, `src/art/drawnPattern.test.ts`
    - Flip_Exempt_Element cases (text input, button, slider), swipe under 48 px ignored, live region text; same seed gives the same spec, different seeds differ
    - _Requirements: 1.5, 1.7, 1.10, 3.7_

- [x] 2. P1: Flippable landing stack (must ship)
  - [x] 2.1 Static cards and Card_Copy
    - Owns: `src/landing/stack/cardCopy.ts`, `src/landing/stack/cards/StoryCard.tsx`, `src/landing/stack/cards/PrivacyCard.tsx`, `src/landing/stack/cards/CreditsCard.tsx`
    - `cardCopy.ts` holds all Card_Copy strings and `countWords`; story in generic words with no trademarked name; privacy and credits content; external links use `rel="noopener noreferrer"` and the existing `GITHUB_URL`
    - _Requirements: 2.1, 2.8, 2.9, 2.10, 8.10_
  - [x] 2.2 Build_Box and say-it-to-shop cards
    - Owns: `src/landing/stack/cards/BuildBoxCard.tsx`, `src/landing/stack/cards/SayDemoCard.tsx`
    - Move the build and speech logic out of `Hero.tsx` into `BuildBoxCard`, keeping every behaviour of `landing-alerts-remix` 3.1 to 3.9; demo card animates with `transform` and `opacity` only and shows one static scene under Reduced_Motion
    - _Requirements: 2.2, 2.3, 2.4, 9.2, 9.3_
  - [x] 2.3 Theme demo and Gallery cards
    - Owns: `src/landing/stack/cards/ThemeDemoCard.tsx`, `src/landing/stack/cards/GalleryCard.tsx`, `src/landing/page/Gallery.tsx`, `src/landing/page/ThemeShowcase.tsx`, `src/landing/page/themeShowcaseDemo.ts`, `src/landing/page/content.ts` (edit the last four only if imports break)
    - Theme demo renders the real StorefrontView in five Themes with five single-choice controls and applies Theme variables to the demo container only; Gallery installs or opens one business with one tap, no network, no duplicate
    - _Requirements: 2.5, 2.6, 2.7_
  - [x] 2.4 Landing_Stack shell and 1-bit styles
    - Owns: `src/landing/stack/LandingStack.tsx`, `src/landing/stack/landingStack.css`
    - Skip link first, one `h1`, "Open my apps" on every Card, polite live region, `inert` on non-top Cards, Previous and Next buttons and tappable edges of at least 44 px, per-Card error boundary, Card state held in `LandingStack` so a flip away and back keeps Build_Box state, 150 to 300 ms `transform` animation, Reduced_Motion zero transition, vertical scroll left to the browser, 1-bit look (2 px borders, hard shadow, Silkscreen headings)
    - _Requirements: 1.5, 1.6, 1.8, 1.9, 1.10, 1.11, 1.12, 1.14, 1.15, 1.16, 2.11, 2.12, 2.13, 2.14, 9.1_
  - [x] 2.5 Wire the Landing_Stack and retire the old page
    - Owns: `src/landing/page/LandingPage.tsx`, `src/landing/page/landingPage.css`, `src/App.tsx` (edit only if landing props change; expected no edit), deletion of `Header.tsx`, `Hero.tsx`, `HowItWorks.tsx`, `WhySection.tsx`, `StorySection.tsx`, `PrivacySection.tsx`, `Footer.tsx`, `PhoneMockup.tsx`, `phoneMockupStory.ts`, `scrollToSection.ts` under `src/landing/page/`
    - `LandingPage.tsx` keeps its path and default export and renders the lazy `LandingStack` chunk with no network call on load; share, order-form and public links still show before it
    - _Requirements: 1.1, 1.2, 1.12, 1.13, 1.17, 8.1_
  - [x] 2.6 Update `landingPage.test.ts`
    - Owns: `src/landing/page/landingPage.test.ts`
    - Retarget section order, Header links, palette contrast and the Phone_Mockup and reduced-motion tests to the Landing_Stack; weaken no privacy, security or accessibility assertion
    - _Requirements: 8.1, 8.9, 2.13_
  - [x] 2.7 Update `sourceScans.test.ts`
    - Owns: `src/storefront/sourceScans.test.ts`
    - Retarget the landing file lists and the Phone_Mockup content scan to `src/landing/stack` and the demo Card; keep the CSS literal scan and CSP checks passing
    - _Requirements: 8.9, 2.12, 9.7_
  - [x] 2.8 Landing_Stack tests
    - Owns: `src/landing/stack/landingStack.test.ts`, `src/landing/page/themeShowcase.property.test.ts`
    - Card count 5 to 7 and order; each Card at 25 words or fewer; Build_Box state survives a flip away and back; every non-top Card is `inert`; focus lands on the new heading and the live region reads "Card 3 of 7"; skip link first; "Open my apps" on every Card; no `fetch` on load; every colour pair at 4.5 to 1 (text) and 3 to 1 (borders, focus); update `themeShowcase.property.test.ts` only if it breaks
    - _Requirements: 1.1, 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 1.13, 2.1, 2.13_

- [x] 3. P2: Cover photo and real images (must ship)
  - [x] 3.1 Cover through local Image_Paths
    - Owns: `src/photos/imageStore.ts`, `src/data/backup.ts`, `src/data/versionHistory.ts` (only if cover restore needs it), `src/share/linkHandler.ts`, `src/share/orderForm.ts`, `src/share/stackShare.ts`, `src/copy/makeItMine.ts`, `src/ai/requestShape.ts`, `src/ai/sanitize.ts`, `src/ai/client.ts`
    - `referencedImageIds` and GC include `coverImageId` of every saved version; backup and restore carry the cover Image_Row and reference; `requestShape.ts` and `makeItMine.ts` import `IMAGE_KEYS` from `stripPhotos.ts`; `sanitize.ts` removes an AI-written `coverImageId` and restores the existing one on edit; no Image_Id is logged
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 4.12, 4.13, 4.14, 4.15, 4.16_
  - [x] 3.2 Cover through publish, server and infra
    - Owns: `src/storefront/publisher.ts`, `src/storefront/api/contract.ts`, `src/storefront/api/storefrontClient.ts`, `src/storefront/localDevApi.ts`, `src/storefront/server/service.ts`, `src/storefront/server/adapter.ts`, `src/storefront/server/memoryAdapter.ts`, `infra/handler.ts`, `infra/promptFormat.ts`, `infra/storefrontHandler.ts`, `infra/types.ts`, `src/ui/PublishSheet.tsx`
    - Publish summary counts the cover; a Set dedupes a shared Image_Id so it uploads once; update deletes unreferenced server photos; unpublish deletes the cover; public response carries `coverImageId` and no bytes; `infra/handler.ts` and `promptFormat.ts` drop or reject the cover key; add no route and no header
    - _Requirements: 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.13, 9.6_
  - [x] 3.3 Cover in the SHOP editor
    - Owns: `src/storefront/shopEditor.ts`, `src/ui/ShopEditor.tsx`, `src/ui/PhotoField.tsx`, `src/ui/ThemePreview.tsx`, `src/ui/VersionHistorySheet.tsx`
    - Choose, replace and remove the cover through `PhotoField` and the Photo_Pipeline with 44 px controls; draft conversion carries `coverImageId` both ways; remove the emoji input but keep `emoji` in the draft so a save leaves it unchanged; Rewind and preview show the cover and Drawn_Pattern fallback
    - _Requirements: 3.3, 3.4, 3.9, 3.10, 4.1, 4.2, 4.4_
  - [x] 3.4 Cover and Drawn_Pattern on the Customer_Page
    - Owns: `src/storefront/customerPage/ShopHero.tsx`, `src/storefront/customerPage/ProductCard.tsx`, `src/storefront/customerPage/photoSrc.ts`, `src/storefront/customerPage/StorefrontView.tsx`, `src/storefront/customerPage/customerPage.css`
    - Hero image order: cover, available product photos, Drawn_Pattern from the shop name; no emoji; cover `alt` is the shop name; ProductCard photo else Drawn_Pattern from the product name; a failed load falls back silently; cover source resolver beside the product one; keep literal style values out of the CSS
    - _Requirements: 3.5, 3.6, 3.7, 3.8, 3.11, 3.12, 6.12_
  - [x] 3.5 Update and extend local-path tests
    - Owns: `src/photos/imageStore.test.ts`, `src/photos/imageLifetime.property.test.ts`, `src/photos/pipeline.test.ts`, `src/data/backupPhotos.property.test.ts`, `src/data/backupPhotos.test.ts`, `src/copy/makeItMine.property.test.ts`, `src/copy/copyAndFamilyLine.test.ts`, `src/ai/themes.test.ts`, `src/ai/themes.property.test.ts`, `src/ai/prompt.test.ts`
    - Extend for `coverImageId` (GC keeps a cover referenced only by an older version; restore keeps the Image_Row; AI sanitize keeps the existing cover); relax nothing
    - _Requirements: 4.3, 4.4, 4.5, 4.12, 4.14, 4.15, 8.9_
  - [x] 3.6 Property test for cover privacy and backup
    - Owns: `src/photos/coverPaths.property.test.ts`
    - **Property 2: The cover never leaks and always survives backup**
    - For any Stack with a `coverImageId` and a random mix of product `imageId` values, the Share_Link, order-form link, local Copy_Stack, server copy payload and AI request contain neither the key nor the value, and a Backup_File round trip restores the same `coverImageId` and its Image_Row. Reuse the generators of `makeItMine.property.test.ts` and `backupPhotos.property.test.ts`. Tag: `Feature: living-stack, Property 2: The cover never leaks and always survives backup`. `numRuns` at least 100
    - **Validates: Requirements 4.5, 4.12, 4.13, 4.14**
  - [x] 3.7 Update and extend publish and server tests
    - Owns: `src/storefront/publisher.test.ts`, `src/storefront/publisher.property.test.ts`, `src/storefront/localDevApi.test.ts`, `src/storefront/localDevImages.test.ts`, `src/storefront/server/service.test.ts`, `src/storefront/server/ddbAdapter.test.ts`, `src/ui/publishSheetPhotos.test.ts`
    - Shared Image_Id uploads once; 51 distinct photos accepted and the 52nd rejected; update deletes unreferenced photos; unpublish deletes the cover; public response includes `coverImageId`; the 16-character emoji limit test stays
    - _Requirements: 4.6, 4.7, 4.8, 4.9, 4.10, 4.11_
  - [x] 3.8 Update editor and flow tests, including Rewind
    - Owns: `src/storefront/shopEditor.test.ts`, `src/ui/shopEditor.render.test.ts`, `src/ui/photoField.test.ts`, `src/ui/shopPhotoThemeFlow.integration.test.ts`, `src/ui/rewind.test.ts`, `src/ui/themePicker.render.test.ts`
    - `rewind.test.ts` (about lines 163-176): replace the assertion that the donut emoji appears in the `RewindPreview` output with a Drawn_Pattern assertion; `shopPhotoThemeFlow.integration.test.ts` (about lines 152-160): replace the emoji-in-preview expectation; `shopEditor.test.ts`: keep the `emoji` lines, add `coverImageId` carry-through and "other edits leave the cover unchanged"; `themePicker.render.test.ts`: emoji and fallback lines only (leave line 52 `data-layout` to Task 5.1); no emoji input in the editor
    - _Requirements: 3.3, 3.4, 3.9, 3.10, 4.2, 8.9_
  - [x] 3.9 Update Customer_Page tests
    - Owns: `src/storefront/customerPage/customerPage.property.test.ts`
    - Replace the emoji-or-placeholder test (about lines 138-160) with Drawn_Pattern and fallback assertions; add Hero has no emoji, cover `alt` equals shop name, fallback order cover then product photos then pattern; leave the layout tests (about 386-420) to Task 5.1
    - _Requirements: 3.5, 3.6, 3.7, 3.8, 3.11, 3.12, 8.9_
  - [x] 3.10 Checkpoint - Verification gate after P2 (Requirement 10.1)
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`; fix every failure before Task 4, 5 or 6 starts
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 10.1_

- [x] 4. P3: Develop effect (droppable)
  - [x] 4.1 Dither_Function
    - Owns: `src/photos/dither.ts`
    - Pure `dither(rgba, w, h)` with a Bayer 8x8 matrix; output length `w*h*4`, each pixel `0,0,0,255` or `255,255,255,255`
    - _Requirements: 5.1, 5.2_
  - [x] 4.2 DevelopImage and the shared frame loop
    - Owns: `src/storefront/customerPage/DevelopImage.tsx`, `src/storefront/customerPage/developLoop.ts`
    - One `img` with `crossOrigin="anonymous"`, hidden canvas, opacity-only cross-fade of 900 ms or less, once per photo (module `Set` of developed ids), one shared `requestAnimationFrame` loop; on `crossOrigin` error reload once without it; canvas, `getImageData` or dither failure shows the plain photo; same path for `data:` and `blob:`; Classic_Hold with a 44 px `aria-pressed` toggle; Reduced_Motion skips the dithered stage except under `classic`
    - _Requirements: 5.3, 5.4, 5.5, 5.6, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13_
  - [x] 4.3 Property test for the Dither_Function
    - Owns: `src/photos/dither.property.test.ts`
    - **Property 3: Dither output is 1-bit, deterministic and size-preserving**
    - Width and height 1 to 64, RGBA array of length `w*h*4`; output has the same length, every pixel black or white with full alpha, and two calls give equal output. Tag: `Feature: living-stack, Property 3: Dither output is 1-bit, deterministic and size-preserving`. `numRuns` at least 100
    - **Validates: Requirements 5.1, 5.2**
  - [x] 4.4 Wire DevelopImage into the Customer_Page
    - Owns: `src/storefront/customerPage/ProductCard.tsx`, `src/storefront/customerPage/ShopHero.tsx`, `src/storefront/customerPage/StorefrontView.tsx`, `src/storefront/customerPage/customerPage.css`, `src/ui/ThemePreview.tsx` (only if it needs the `hold` prop)
    - Photos render through `DevelopImage`; `StorefrontView` passes `hold` (Theme `classic`) and the reduced-motion flag; add no header, route or CORS rule
    - _Requirements: 5.4, 5.6, 5.7, 5.11, 5.12, 9.3_
  - [x] 4.5 Develop effect tests
    - Owns: `src/storefront/customerPage/develop.test.ts`
    - Runs once per photo; `crossOrigin` failure falls back to a plain photo; dither or canvas failure shows the plain photo; Classic toggle has `aria-pressed` and a 44 px target; Reduced_Motion skips the dithered stage for non-classic Themes
    - _Requirements: 5.4, 5.8, 5.9, 5.11, 5.12, 5.13_

- [x] 5. P4: Theme compositions (droppable theme by theme)
  - [x] 5.1 Widen Layout_Id and make layout tests registry-driven
    - Owns: `src/storefront/theme/themes.ts`, `src/storefront/theme/themeIds.ts` (only if types move), `src/storefront/theme/themes.test.ts`, `src/storefront/customerPage/ThemedRoot.tsx`, `src/ui/themePicker.render.test.ts`, `src/storefront/customerPage/customerPage.property.test.ts`
    - `ThemeLayout` becomes `'grid' | 'list' | 'stack' | 'editorial' | 'menu' | 'poster' | 'filmstrip'`; no Theme assignment changes yet; update `themes.test.ts` (about lines 47-51), `themePicker.render.test.ts` (line 52) and the layout tests (about lines 386-420) to read the layout from the registry so they pass while themes ship one at a time
    - _Requirements: 6.1, 6.2, 6.12, 8.9_
  - [x] 5.2 Classic gets `stack`
    - Owns: `src/storefront/theme/themes.ts`, `src/storefront/customerPage/StorefrontView.tsx`, `src/storefront/customerPage/customerPage.css`
    - Set `classic` to `stack`; wrap the same `ProductCard` list with `useFlip(size)`, mark non-top cards `inert`, add the "Show full list" control; text over photos on a solid surface variable. To drop this theme leave `classic` on its current layout and skip the CSS block
    - _Requirements: 6.1, 6.3, 6.8, 6.10, 6.11, 6.13, 6.14_
  - [x] 5.3 Modern gets `editorial`
    - Owns: `src/storefront/theme/themes.ts`, `src/storefront/customerPage/customerPage.css`
    - Set `modern` to `editorial`: large cover and a Product index, rules selected by `[data-layout='editorial']`, literal values in `themes.ts` variables. To drop, leave the current layout
    - _Requirements: 6.1, 6.4, 6.8, 6.10, 6.11, 6.12, 6.14_
  - [x] 5.4 Café gets `menu`
    - Owns: `src/storefront/theme/themes.ts`, `src/storefront/customerPage/customerPage.css`
    - Set `cafe` to `menu`: printed-menu layout with a dotted leader between name and price. To drop, leave the current layout
    - _Requirements: 6.1, 6.5, 6.8, 6.10, 6.11, 6.12, 6.14_
  - [x] 5.5 Street gets `poster`
    - Owns: `src/storefront/theme/themes.ts`, `src/storefront/customerPage/customerPage.css`
    - Set `street` to `poster`: oversized prices and a ticket-style frame per Product. To drop, leave the current layout
    - _Requirements: 6.1, 6.6, 6.8, 6.10, 6.11, 6.12, 6.14_
  - [x] 5.6 Dark gets `filmstrip`
    - Owns: `src/storefront/theme/themes.ts`, `src/storefront/customerPage/customerPage.css`
    - Set `dark` to `filmstrip`: full-bleed photos in a strip that scrolls inside its own region with no page-level sideways scroll. Keep `.ps-timeline__step`, `.ps-handoff__link` and `.ps-btn` rules unchanged. To drop, leave the current layout
    - _Requirements: 6.1, 6.7, 6.8, 6.10, 6.11, 6.12, 6.14_
  - [x] 5.7 Property test for content invariance
    - Owns: `src/storefront/customerPage/compositions.property.test.ts`
    - **Property 4: Five themes, one content**
    - For any valid Storefront, `StorefrontView` under each of the five Themes shows the same Products, names, prices, descriptions, categories and controls in the same DOM order, excluding Layout_Id chrome ("Show full list", flip buttons, live region). Follow `customerPage.property.test.ts` (`renderToStaticMarkup`, `withoutLayoutAttrs`). Tag: `Feature: living-stack, Property 4: Five themes, one content`. `numRuns` at least 100
    - **Validates: Requirements 6.8, 6.9**

- [x] 6. P5: Owner home deck (droppable)
  - [x] 6.1 HomeDeck component
    - Owns: `src/ui/HomeDeck.tsx`, `src/ui/homeDeck.css`
    - `ul > li` in today's order, each opened by a 44 px control, fan drawn in CSS or SVG, flip-open animation that is Reduced_Motion safe, then calls the existing open handler; uses `src/flip/**` read-only; zero, one and 50 or more apps stay reachable from 320 px to 1440 px without sideways page scroll
    - _Requirements: 7.1, 7.2, 7.3, 7.5, 9.1, 9.2_
  - [x] 6.2 Mount the deck in HomeDashboard
    - Owns: `src/ui/HomeDashboard.tsx`
    - Mount `HomeDeck` in place of the current list; backup, restore, alerts panel, badge, dashboard and chat box are unchanged; do not edit `App.tsx`. To drop P5, skip this task and 6.1
    - _Requirements: 7.4, 7.6_
  - [x] 6.3 Home_Deck tests
    - Owns: `src/ui/homeDeck.test.ts`
    - List semantics and order; 0, 1 and 50 apps; each control is 44 px; open handler called once
    - _Requirements: 7.1, 7.2, 7.3, 7.5_

- [x] 7. Steering documents and credits
  - [x] 7.1 Update `retro-style.md` and `storefront-themes.md`
    - Owns: `.kiro/steering/retro-style.md`, `.kiro/steering/storefront-themes.md`
    - Describe the Landing_Stack, Layout_Ids (as shipped) and the superseded theme table rules (Layout and Header columns, Grid and List sentences, the 900 ms Develop_Effect exception)
    - Keep in `retro-style.md`: the word Classic, the phrases "app shell", "landing page", "SHOP editor", "sheets", "bottom bar" and "More menu", the sentence "not bound by the retro palette", and a `fileMatchPattern` containing `src/landing/**`, `src/storefront/theme/themes.ts` and `src/ui/**`
    - Keep in `storefront-themes.md`: each canonical id in backticks, the words "CSS variable", "Layout", "Header", "WCAG AA", "44 px", "prefers-reduced-motion", "Legacy" and "fallback", and a `fileMatchPattern` containing `src/storefront/theme/**`
    - _Requirements: 8.4, 8.6, 8.7, 8.8_
  - [x] 7.2 Update `product.md` and `security.md`
    - Owns: `.kiro/steering/product.md`, `.kiro/steering/security.md`
    - Describe the card-stack landing, cover photo, retired emoji input, 51-photo limit, the canvas and CORS rule (no new header or route) and that `coverImageId` is stripped from share, copy and AI paths; keep every string `src/repoScans.test.ts` requires
    - _Requirements: 8.6, 8.7, 4.12, 4.13, 5.7_
  - [x] 7.3 Update `stack-schema.md`, `tech.md` and `CREDITS.md`
    - Owns: `.kiro/steering/stack-schema.md`, `.kiro/steering/tech.md`, `CREDITS.md`
    - Describe `coverImageId`, `schemaVersion` 5, `IMAGE_KEYS` and the new folders (`src/flip/`, `src/art/`, `src/landing/stack/`, `src/photos/dither.ts`, `src/ui/HomeDeck.tsx` if shipped); list in `CREDITS.md` every new asset with an open licence; write no trademarked name of the 1987 product, only "1980s personal card software"
    - _Requirements: 8.6, 8.10_

- [ ] 8. Final verification and manual handoff
  - [x] 8.1 Checkpoint - Final verification
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`; fix every failure and report each result. Do not deploy, commit or push.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 10.2, 10.6_
  - [~] 8.2 Manual real-phone checks (the user ticks these; the agent must NOT mark this task or any item done)
    - Leave this task unchecked. The agent lists the items and the user runs them on a real phone and ticks the box.
    - Cover photo: choose, replace and remove it in the SHOP editor, then check the Hero on a published shop
    - Product photo: add one and check the Develop_Effect and the Classic toggle on a published shop
    - Build from landing: type and speak a sentence in the Build_Box on the Landing_Stack and get a stack
    - Make it mine: copy a shared app and a published shop, and check no cover or photo ids carry over
    - Rewind: restore an older version and check the cover and photos come back
    - Alert sound: place an order while the app is open and hear the chime
    - Also: swipe and edge taps, flipping inside a text field, offline start, Reduced_Motion, each Composition at 320 px, and the Home_Deck
    - _Requirements: 10.4, 10.5_

- [x] 9. Visual polish (keeps all data, privacy and accessibility behaviour; 25 words or fewer per Card; no raster file, no new dependency, no trademarked name of the 1987 product)
  - [x] 9.1 Landing pile, 3D flip and controls
    - Owns: `src/landing/stack/LandingStack.tsx`, `src/landing/stack/landingStack.css`, `src/landing/stack/landingStack.test.ts`, `src/landing/page/landingPage.test.ts`, `src/flip/useFlip.ts`, `src/flip/useFlip.test.ts`
    - Real pile: 3 to 4 offset card edges behind the Top_Card, each with a drawn index tab naming its Card (labels defined in `LandingStack.tsx`); tapping a tab jumps to that Card with a 44 px target
    - Flip: the Top_Card lifts, turns on its long edge with CSS 3D and tucks behind the pile in 300 ms or less, transform and opacity only; reverse for Previous; Reduced_Motion is instant
    - Corner page-curl Previous and Next buttons inside the card replace the side strips; the card uses the full phone width minus 12 px margins
    - Use `100dvh` and safe-area insets; the whole card and controls are visible at 320x568, 375x667, 375x812 and 1280x800; only a tall card body scrolls inside itself
    - Arrow keys work on load with nothing focused and after pressing Next, never flip from inputs or radio groups, and two `useFlip` stacks on one page never both react (document-level keys are opt-in, so the Customer_Page stack is unaffected)
    - "Open my apps" becomes one small persistent control outside the Cards
    - Desktop: deck about 900 px wide; card body in two columns, `.ls-card__text` left and `.ls-card__art` right (the class contract 9.2 renders)
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.14, 1.15, 1.16, 2.11, 2.13, 9.1_
  - [x] 9.2 Landing illustrations and card layouts
    - Owns: `src/landing/stack/cards/**` (a new `src/landing/stack/cards/cards.css` is allowed), `src/landing/stack/cardCopy.ts`, new `src/art/illustrations/**`
    - Original 1-bit SVG scenes on a pixel grid of at least 64x64 cells with dither shading, drawn efficiently (merged paths, not one element per cell), `aria-hidden`: shop counter opening (Card 1), speech turning into cards (Card 2), one scene each for café, tailor, salon and grocery (Card 4), an old computer with a deck (Card 5), a phone with a lock (Card 6); no emoji, no icon tiles
    - Each Card wraps its text in `.ls-card__text` and its scene in `.ls-card__art` and fills the dead space with the scene
    - Card 4 is four illustrated shop fronts in a street, each a button that keeps today's install or open behaviour
    - Card 1: hide example chips beyond two on short phones; Build my shop is the dominant button
    - Card 3: Theme choices in one compact row; the shop preview fills the rest of the card and starts with Products visible
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.12_
  - [x] 9.3 Fine Drawn_Pattern
    - Owns: `src/art/drawnPattern.ts`, `src/art/DrawnPattern.tsx`, `src/art/drawnPattern.test.ts`
    - Replace coarse checkerboards with fine deterministic 1-bit art: a dithered gradient plus a large drawn initial of the product or shop name; same seed, same output; keep the `data-pattern` attribute, `aria-hidden` and `currentColor`
    - _Requirements: 3.5, 3.6, 3.7_
  - [x] 9.4 Home_Deck fan
    - Owns: `src/ui/HomeDeck.tsx`, `src/ui/homeDeck.css`, `src/ui/homeDeck.test.ts`
    - A real overlapping fan of tall cards with drawn index tabs and app names; 1, 2, 10 and 50 apps stay reachable, every target at least 44 px; keep `ul > li` order and the open handler
    - _Requirements: 7.1, 7.2, 7.3, 7.5_
  - [x] 9.5 Checkpoint - Polish verification
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`; open the app in a browser at 320x568, 375x667, 375x812 and 1280x800; check every landing Card, all five Theme shops with add to cart, checkout and tracking, a cover photo and a product photo, the Develop_Effect and the Classic colour toggle; fix failures; report what was actually seen and list anything not checked. Do not deploy, commit or push.
    - _Requirements: 10.1, 10.2, 10.6_

- [x] 10. Final fixes (no new features; keeps all data, privacy and accessibility behaviour)
  - [x] 10.1 Home_Deck tabs pinned to the top
    - Owns: `src/ui/homeDeck.css`, `src/ui/HomeDeck.tsx`, `src/ui/homeDeck.test.ts`
    - The card button centres its content, so the tab sits mid-card and earlier app names are hidden; pin each tab to the top of its card (flex column, `justify-content: flex-start`, `align-items: flex-start`) so every name is visible with 2, 10 and 50 apps; verify in a browser
    - _Requirements: 7.1, 7.2, 7.3_
  - [x] 10.2 Customer_Page develop alignment, Classic controls and tracking spacing
    - Owns: `src/storefront/customerPage/customerPage.css`, `src/storefront/customerPage/StorefrontView.tsx`, `src/storefront/customerPage/DevelopImage.tsx` and their tests
    - The develop canvas matches the img's `object-fit` and `object-position` (cover in the Hero and cards) so the 1-bit and colour images align exactly in all five Themes
    - Classic: one compact control row (small previous and next arrows, "1 / 8", list toggle) with 44 px targets; the colour toggle sits below the product photo instead of covering it; the cover toggle may stay in its corner
    - Tracking page: space between the WhatsApp and Back buttons
    - _Requirements: 5.3, 5.4, 5.12, 6.3, 6.10_
  - [x] 10.3 Landing Gallery street and Build_Box buttons
    - Owns: `src/landing/stack/cards/GalleryCard.tsx`, `src/landing/stack/cards/cards.css`, `src/landing/stack/landingStack.css`
    - On phones the four shops form a large 2x2 street that fills the card; at 320x568 Build my shop and Speak sit side by side with no cut-off
    - _Requirements: 2.2, 2.6, 1.16_
  - [x] 10.4 Checkpoint - Final fixes verification
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`; check the changes in a browser at 320x568, 375x667 and 1280x800; in each of the five Themes place one test order through checkout and tracking; test the Classic colour toggle and swipe; report only what was actually seen. Do not deploy, commit or push.
    - _Requirements: 10.1, 10.2, 10.6_

- [ ] 12. Shop limits (small change; no new feature beyond the caps)
  - [ ] 12.1 Cap live shops per device and in total
    - Owns: `src/storefront/server/service.ts`, `adapter.ts`, `memoryAdapter.ts`, `infra/server/ddbAdapter.ts`, `infra/storefrontHandler.ts`, `src/storefront/localDevApi.ts`, `src/storefront/api/storefrontClient.ts`, `src/storefront/publisher.ts`, `src/ui/PublishSheet.tsx`, `infra/template.yaml`, `README.md` and their tests
    - At most 2 live shops per device token and at most 500 live shops in total (env `MAX_LIVE_SHOPS`, default 500). The device token is hashed like IPs and never stored raw. Unpublish frees a slot. Over a cap, `POST /storefronts` answers 409 `shop_limit`. Updates, orders and photos for existing shops are never blocked
    - Existing limits stay (publish 10/h per IP, orders 20 per 10 min per IP and 100 per shop, photos, AI 10/min and `AI_DAILY_CAP`). `AI_DAILY_CAP` and `MAX_LIVE_SHOPS` become SAM parameters with defaults 300 and 500
    - PublishSheet shows "You can have 2 live shops. Close one to publish another." on `shop_limit`; nothing else changes
    - Tests: the 3rd publish from one device is refused; unpublish then publish works; the global cap works; updates and orders still work at the cap
    - README: a short "Limits" section listing every limit
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`. Do not deploy, commit or push; never open `infra/.env`
- [ ] 13. Friendly publish and Build_Box errors (small fix; no new feature)
  - [ ] 13.1 Show plain messages for rate limits
    - Owns: `src/ui/PublishSheet.tsx`, `src/ui/publishErrors.ts`, `src/landing/stack/cards/BuildBoxCard.tsx` and their tests
    - PublishSheet: a 429 (`RateLimitedError`) shows "Too many shops published from this network. Please try again in an hour."; any other unknown error shows "Something went wrong. Try again."; a raw code such as `rate_limited` is never shown
    - Build_Box: `AIDailyCapError` shows `AI_DAILY_CAP_MESSAGE`; a rate-limit error shows `AI_RATE_LIMIT_MESSAGE` with its countdown like ChatEditor; any other error keeps `LANDING_AI_FAILED_MESSAGE`; the typed words stay in the box
    - Tests for both. Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`. Do not deploy, commit or push; never open `infra/.env`
- [x] 14. Optional WhatsApp number (small fix; no new feature)
  - [x] 14.1 Let a shop publish without a WhatsApp number
    - Owns: `src/storefront/publisher.ts`, `src/storefront/shopEditor.ts`, `src/ui/ShopEditor.tsx`, `src/ui/PublishSheet.tsx`, `src/ui/publishErrors.ts` and their tests
    - Remove the `NoWhatsappError` check; the server already accepts an empty `whatsapp`
    - With an empty number the publish summary shows no WhatsApp notice or number line, and the customer order page hides "Tell the shop on WhatsApp"; orders, tracking and alerts are unchanged
    - ShopEditor labels the field "WhatsApp number (optional)"; an empty number is valid and a typed one must still have 8 to 15 digits
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`. Do not deploy, commit or push; never open `infra/.env`
- [x] 15. Hero side gutter (small fix; no new feature)
  - [x] 15.1 Align the hero scene, panel and product list
    - Owns: `src/storefront/customerPage/customerPage.css` and `src/storefront/customerPage/develop.test.ts`
    - On the customer shop page the hero art no longer runs edge to edge; the page gives a 16 px side gutter on phones and 24 px from 768 px, so the scene, its info panel and the product list share one left and right edge in all five Themes
    - Keep the photo-cover look (`object-fit: cover`), use Theme variables only, and allow no sideways scroll at 320 px
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`. Do not deploy, commit or push; never open `infra/.env`
- [x] 16. Back to intro (small fix; no new feature)
  - [x] 16.1 Let the owner see the landing stack again
    - Owns: `src/App.tsx`, `src/landing/useIntro.ts` and their tests
    - HomeScreen has a 44 px "Back to intro" button at the top that shows the landing stack again; it clears no data and keeps the Returning_Flag
    - "Open my apps" on the landing returns to the home screen; the phone or browser Back button from the intro also returns to the home screen instead of leaving the site (opening the intro adds one history entry)
    - Run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`. Do not deploy, commit or push; never open `infra/.env`
## Notes

- No test sub-task is optional, so no `*` markers are used.
- Sub-task 8.2 is for the user. The agent never marks it done.
- Dropping P3, P4 or P5: skip the whole task (Tasks 4, 5, 6) and describe only what shipped in Task 7. For P4, skip individual theme sub-tasks 5.2 to 5.6; 5.7 still holds for the themes that shipped.
- Shared files by wave: `StorefrontView.tsx` and `customerPage.css` go to 3.4, then 4.4, then 5.2 (and `customerPage.css` to 5.3 to 5.6 in order); `themes.ts` goes to 5.1 to 5.6 in order; `HomeDashboard.tsx` only to 6.2; `App.tsx` only to 2.5.
- Task 9 (visual polish) runs 9.1 to 9.4 in parallel with no shared files, then 9.5; 8.2 stays last and is ticked by the user.
- Task 16 (back to intro) is one sub-task; 8.2 stays last.
- Task 15 (hero gutter) is one sub-task; 8.2 stays last.
- Task 14 (optional WhatsApp) is one sub-task; 8.2 stays last.
- Task 13 (friendly errors) is one sub-task; 8.2 stays last.
- Task 12 (shop limits) is one sub-task; 8.2 stays last and is ticked by the user.
- Task 10 (final fixes) runs 10.1 to 10.3 in parallel with no shared files, then 10.4; no new features; 8.2 stays last and is ticked by the user.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"] },
    { "id": 1, "tasks": ["1.5", "1.6", "1.7"] },
    { "id": 2, "tasks": ["2.1", "2.2", "2.3", "3.1", "3.2", "3.3", "3.4"] },
    { "id": 3, "tasks": ["2.4", "3.5", "3.6", "3.7", "3.8", "3.9"] },
    { "id": 4, "tasks": ["2.5"] },
    { "id": 5, "tasks": ["2.6", "2.7", "2.8"] },
    { "id": 6, "tasks": ["3.10"] },
    { "id": 7, "tasks": ["4.1"] },
    { "id": 8, "tasks": ["4.2", "4.3"] },
    { "id": 9, "tasks": ["4.4"] },
    { "id": 10, "tasks": ["4.5"] },
    { "id": 11, "tasks": ["5.1"] },
    { "id": 12, "tasks": ["5.2"] },
    { "id": 13, "tasks": ["5.3"] },
    { "id": 14, "tasks": ["5.4"] },
    { "id": 15, "tasks": ["5.5"] },
    { "id": 16, "tasks": ["5.6"] },
    { "id": 17, "tasks": ["5.7"] },
    { "id": 18, "tasks": ["6.1"] },
    { "id": 19, "tasks": ["6.2", "6.3"] },
    { "id": 20, "tasks": ["7.1", "7.2", "7.3"] },
    { "id": 21, "tasks": ["8.1"] },
    { "id": 22, "tasks": ["9.1", "9.2", "9.3", "9.4"] },
    { "id": 23, "tasks": ["9.5"] },
    { "id": 24, "tasks": ["10.1", "10.2", "10.3"] },
    { "id": 25, "tasks": ["10.4"] },
    { "id": 26, "tasks": ["12.1"] },
    { "id": 27, "tasks": ["13.1"] },
    { "id": 28, "tasks": ["14.1"] },
    { "id": 29, "tasks": ["15.1"] },
    { "id": 30, "tasks": ["16.1"] },
    { "id": 31, "tasks": ["8.2"] }
  ]
}
```
