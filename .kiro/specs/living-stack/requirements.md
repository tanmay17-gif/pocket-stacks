# Requirements Document

## Introduction

This feature makes the 1980s card-and-stack idea the visible interface of Pocket Stacks again. The look is original and tactile: 1-bit cards, hard shadows and drawn dither patterns. It is not a generic landing page. It builds on `landing-alerts-remix`, `landing-themes-photos`, `live-storefront`, `whatsapp-sharing` and `local-data`.

Five parts, in priority order. P1 and P2 must ship. P3, P4 and P5 are separate requirements that can each be dropped without breaking the others.

- **P1 Flippable landing stack (Requirements 1, 2).** The scrolling landing page becomes one stack of five to seven 1-bit cards.
- **P2 Cover photo and real images (Requirements 3, 4).** A shop gets an optional cover photo. Products without a photo get a drawn 1-bit pattern in place of emoji. Every `imageId` path is traced and covered for `coverImageId`.
- **P3 Develop effect (Requirement 5).** A photo appears as an ordered-dither 1-bit image and develops into colour once.
- **P4 Theme compositions (Requirement 6).** Each theme gets its own page composition, built from one set of content components.
- **P5 Owner home deck (Requirement 7).** Saved apps are drawn as a fanned deck and open with the same flip.

Time budget: 24 working hours. P1 7 h, P2 6 h, P3 3 h, P4 4 h, P5 1 h, steering, test updates and verification 3 h. The cut line is P1 and P2. If time runs short, drop P5 first, then P4 theme by theme, then P3.

Fixed limits: at most 10 requirements, at most 4 correctness properties, no new runtime dependency, no new backend route, no change to the Content_Security_Policy for scripts, fonts and styles.

## Glossary

- **Pocket_Stacks_App**: The installable progressive web app used by the shop owner.
- **Landing_Stack**: The first-visit screen, one stack of Cards. It replaces the scrolling Landing_Page of `landing-alerts-remix`.
- **Card**: One face of a stack. Only the Top_Card is visible and interactive.
- **Top_Card**: The Card at the current Card_Index.
- **Card_Index**: The position of the Top_Card, from 0 to n-1 for a stack of n Cards.
- **Flip**: A change of the Top_Card to the next or previous Card, with wrap-around: next from the last Card shows the first Card, and previous from the first Card shows the last Card.
- **Flip_Controller**: The one shared piece of code that holds the Card_Index, the Flip rules and the Flip inputs. The Landing_Stack, the Classic composition and the Home_Deck use it.
- **Flip_Exempt_Element**: A text input, textarea, select, contenteditable element, button, link, slider or any element with an `aria-` role of an interactive widget. A key press or swipe that starts in one does not cause a Flip.
- **Card_Copy**: The words on a Card, not counting form labels, button text and demo shop content.
- **Build_Box**: The text input with microphone, example chips, send button, offline message and failure message that sends the owner's words to the AI_Builder through the existing create flow.
- **Demo_Shop**: The sample Storefront taken from a Starter_Stack and shown on Cards 2 and 3.
- **Gallery**: The four Starter_Stacks: café, tailor, salon and grocery.
- **Stack_Schema**: The Zod schema in `src/schema/` that validates Stacks, Storefronts and Products.
- **Storefront**: The optional shop section of a Stack, with a Theme_Id and up to 50 Products.
- **Product**: An item of a Storefront. It may hold an Image_Id and keeps its legacy `emoji` field.
- **Image_Id**: A random base64url identifier of 22 to 64 characters from `A-Z a-z 0-9 _ -` that links a Product to a stored photo.
- **Cover_Image_Id**: The optional `storefront.coverImageId`, an Image_Id for the shop's cover photo.
- **Photo_Pipeline**: The on-device code that decodes, orients, resizes (longest side at most 600 px), compresses (at most 40,960 bytes) and strips metadata from a chosen picture.
- **Image_Store**: The `images` table in IndexedDB.
- **Image_Paths**: Every code path that reads, writes, copies, sends or deletes an Image_Id, listed in Requirement 4.
- **Drawn_Pattern**: A 1-bit pattern drawn in SVG, CSS or canvas and seeded from a text. The same text always gives the same pattern.
- **Hero**: The top part of the Customer_Page.
- **Customer_Page**: The public shop page opened from the Public_Link.
- **StorefrontView**: The shared component in `src/storefront/customerPage/` that renders a Storefront for the Customer_Page, the Theme_Preview and the landing theme demo.
- **Theme_Registry**: The static map in `src/storefront/theme/themes.ts` from canonical Theme_Id to Theme.
- **Layout_Id**: A fixed identifier in the Theme_Registry that names a page composition: `grid`, `list`, `stack`, `editorial`, `menu`, `poster` or `filmstrip`.
- **Composition**: The arrangement of the Hero and Products defined by a Layout_Id.
- **Dither_Function**: The pure function that turns RGBA pixels, a width and a height into a 1-bit Bayer 8x8 ordered-dither image.
- **Develop_Effect**: The one-time change of a photo from its dithered form to its colour form.
- **Classic_Hold**: The permanent dithered display of photos under the `classic` Theme.
- **Home_Screen**: The owner's screen that lists saved apps.
- **Home_Deck**: The fanned deck of saved apps on the Home_Screen.
- **Share_Link**: A link or payload that carries a Stack's structure to another person.
- **Make_It_Mine**: The action that creates a private Copy_Stack from a shared app or a Published_Shop.
- **Backup_File**: The JSON file made by the existing backup function.
- **Publisher**: The part of the Pocket_Stacks_App that publishes, updates and unpublishes a Storefront and uploads photos.
- **Storefront_API**: The backend HTTP API served by one Lambda behind one HTTP API Gateway.
- **AI_Builder**: The component that turns user words into Stacks and patches through the AI_Route.
- **Reduced_Motion**: The `prefers-reduced-motion: reduce` setting.
- **Steering_Docs**: The files in `.kiro/steering/`.
- **Repo_Scans**: The tests in `src/repoScans.test.ts` and `src/storefront/sourceScans.test.ts`.

## Requirements

### Requirement 1: Flippable landing stack (P1, must ship)

**User Story:** As a first-time visitor, I want the first screen to be one stack of cards that I flip through, so that the app shows what it is instead of describing it.

#### Acceptance Criteria

1. WHILE the Returning_Flag is absent, THE Pocket_Stacks_App SHALL show the Landing_Stack instead of the Home_Screen.
2. THE Landing_Stack SHALL hold between five and seven Cards in this order: Build_Box, say-it-to-shop demo, theme demo, Gallery, 1980s story, privacy, credits links. WHERE fewer than seven Cards ship, THE Landing_Stack SHALL omit only the demo Card (2) or the credits Card (7).
3. THE Flip_Controller SHALL keep the Card_Index an integer from 0 to n-1 after every Flip.
4. WHEN the visitor flips to the next Card and then to the previous Card, THE Flip_Controller SHALL show the Card that was the Top_Card before both Flips.
5. THE Landing_Stack SHALL accept a Flip from a horizontal swipe of at least 48 px whose horizontal distance is larger than its vertical distance, from two visible buttons "Previous card" and "Next card", from the ArrowLeft and ArrowRight keys, and from tapping the visible edge of the previous or next Card.
6. THE Landing_Stack SHALL give each button and each tappable Card edge a target of at least 44 px by 44 px at every viewport width from 320 px to 1440 px.
7. IF a key press or swipe starts in a Flip_Exempt_Element, THEN THE Landing_Stack SHALL cause no Flip.
8. WHEN the visitor flips away from Card 1 and back, THE Landing_Stack SHALL show the same Build_Box text, the same chosen example and the same send, offline and failure state as before the Flip.
9. WHILE a Card is not the Top_Card, THE Landing_Stack SHALL make that Card inert: not focusable, not clickable and hidden from assistive technology.
10. WHEN a Flip completes, THE Landing_Stack SHALL move focus to the heading of the new Top_Card and announce its position in a polite live region, for example "Card 3 of 7".
11. THE Landing_Stack SHALL contain one `h1` element, a skip link as the first focusable element that moves focus to the Build_Box, and a control named "Open my apps" reachable from every Card.
12. WHEN the visitor taps "Open my apps", THE Pocket_Stacks_App SHALL set the Returning_Flag and show the Home_Screen.
13. THE Landing_Stack SHALL load as its own lazy chunk, so that a returning user does not download it, and SHALL make no network request when it loads.
14. THE Landing_Stack SHALL leave page scrolling, wheel input and vertical touch panning to the browser, and SHALL scroll the content of a Card taller than the viewport inside that Card.
15. WHEN a Flip runs, THE Landing_Stack SHALL animate with CSS transforms only, for 150 ms to 300 ms.
16. WHILE Reduced_Motion is set, THE Landing_Stack SHALL show the new Top_Card at once with no movement and no transition.
17. WHILE an app is shared by a Share_Link, an order-form link or a Public_Link, THE Pocket_Stacks_App SHALL show that link's screen before the Landing_Stack.

### Requirement 2: Card content and 1-bit look (P1, must ship)

**User Story:** As a first-time visitor, I want short, working cards with an original 1980s card look, so that I can start building at once and remember the app.

#### Acceptance Criteria

1. THE Landing_Stack SHALL keep the Card_Copy of every Card at 25 words or fewer, and an automated test SHALL count the words of each Card.
2. THE Build_Box Card SHALL keep every behaviour of `landing-alerts-remix` criteria 3.1 to 3.9: a visible label, an example sentence placeholder, a send button that stays disabled while the text is blank, a microphone button shown only where speech recognition exists, at least four example chips that fill the text and send nothing, the offline message "Offline: using works, AI editing paused.", and a failure message with a retry button that keeps the typed words.
3. THE say-it-to-shop demo Card SHALL show a sentence turning into shop cards, drawn in code with original Demo_Shop content, using only CSS `transform` and `opacity` animation.
4. WHILE Reduced_Motion is set, THE say-it-to-shop demo Card SHALL show one static final scene.
5. THE theme demo Card SHALL render the Demo_Shop with the real StorefrontView in each of the five Themes, view-only, with five single-choice controls named "Classic 1-bit", "Modern Clean", "Warm Café", "Bold Street" and "Dark Pro", and SHALL apply Theme variables to the demo container only.
6. WHEN the visitor selects a Theme on the theme demo Card, THE Landing_Stack SHALL redraw the Demo_Shop within 200 ms and make no network request.
7. THE Gallery Card SHALL show the four Gallery businesses, SHALL install or open one with one tap without a network request, and SHALL create no second copy of a business that is already installed.
8. THE story Card SHALL say in generic words that 1980s personal card software let ordinary people build small apps, and SHALL contain no trademarked name of that product or its maker.
9. THE privacy Card SHALL state that records stay on the phone, that only a shop the owner publishes goes online, that no account is needed, and that order alerts work only while the app is open.
10. THE credits Card SHALL link to `CREDITS.md`, to the GitHub address held in the existing `GITHUB_URL` constant and name the licence, and SHALL open external links with `rel="noopener noreferrer"`.
11. THE Landing_Stack SHALL draw every Card as 1-bit art: black on white, 2 px borders, a hard offset shadow with no blur, dither fills drawn in SVG, CSS or canvas, and the Silkscreen font for Card headings.
12. THE Landing_Stack SHALL contain no grid of rounded icon tiles, no gradient blob, no emoji used as decoration, no raster file, no remote asset, no stock photo, and no invented testimonial, number, rating or customer.
13. THE Landing_Stack SHALL use body text of at least 16 px with a Contrast_Ratio of at least 4.5 to 1 for text and at least 3 to 1 for focus outlines, input borders and large text, and an automated test SHALL check every colour pair.
14. THE Landing_Stack SHALL lay out without horizontal page scrolling from 320 px to 1440 px, with a visible focus outline on every focusable element.

### Requirement 3: Cover photo and drawn fallbacks (P2, must ship)

**User Story:** As a shop owner, I want a cover photo for my shop and a clean drawn picture where a product has no photo, so that the shop looks like mine without emoji clutter.

#### Acceptance Criteria

1. THE Stack_Schema SHALL accept an optional `coverImageId` on Storefront with the Image_Id format, and SHALL reject a value that holds a URL, a `data:` string or a character outside the Image_Id format.
2. THE Pocket_Stacks_App SHALL raise `CURRENT_SCHEMA_VERSION` from 4 to 5 with a pure migration that adds no field and changes no data, so that stacks, backups and published shops made before this feature stay valid.
3. THE SHOP_Editor SHALL let the owner choose, replace and remove the cover photo, with a thumbnail and controls of at least 44 px, and SHALL send each chosen picture through the existing Photo_Pipeline with the same size limits and error messages as a product photo.
4. WHEN the owner removes the cover photo, THE SHOP_Editor SHALL clear `coverImageId` in the draft.
5. THE Customer_Page, THE Theme_Preview and THE landing theme demo SHALL fill the Hero image with the first available of: the cover photo, the photos of available Products, a Drawn_Pattern seeded from the shop name.
6. THE Hero SHALL contain no emoji.
7. WHILE a Product holds no loadable photo, THE StorefrontView SHALL draw a Drawn_Pattern seeded from the Product's name in the place of its photo, hidden from assistive technology.
8. IF a cover photo or product photo fails to load or has no Image_Row, THEN THE StorefrontView SHALL use the next fallback of criteria 5 and 7 and show no error.
9. THE Stack_Schema SHALL keep the Product `emoji` field, and THE SHOP_Editor SHALL show no emoji input.
10. WHEN the owner saves the SHOP_Editor, THE Pocket_Stacks_App SHALL keep the stored `emoji` value of every Product unchanged.
11. THE Customer_Page, THE Theme_Preview and THE landing page SHALL render no Product `emoji`.
12. THE Hero cover photo SHALL have `alt` text equal to the shop name, and a Product photo SHALL keep `alt` text equal to the Product name.

### Requirement 4: Every Image_Id path covers the cover (P2, must ship)

**User Story:** As a shop owner, I want the cover photo handled as safely as product photos everywhere, so that it is never lost, leaked or changed by the AI.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL treat `coverImageId` in each Image_Path below exactly as the existing `imageId` is treated, except where a criterion says otherwise: schema and migration, editor draft conversion in both directions, live preview, `referencedImageIds` and garbage collection, version history and Rewind, backup and restore, publish summary, upload, update, unpublish, public contract, Share_Link, order form, Make_It_Mine (local and server copy payload), AI request, AI sanitize, local-dev API.
2. WHEN `storefrontToDraft` and the draft-to-Storefront conversion run, THE SHOP_Editor SHALL carry `coverImageId` through, and editing any other field SHALL leave `coverImageId` unchanged.
3. WHEN the Image_Store collects referenced ids, THE Pocket_Stacks_App SHALL include `coverImageId` of every saved version of a Stack, delete an Image_Row only when no saved version references it as a cover or a product photo, and delete the Image_Rows of a deleted Stack.
4. WHEN the owner restores a version, THE Pocket_Stacks_App SHALL restore its `coverImageId` and keep the Image_Row.
5. WHEN the Pocket_Stacks_App creates a Backup_File, THE Pocket_Stacks_App SHALL include the Image_Row of the cover with the same validation as other Image_Rows, and WHEN it restores a Backup_File, THE Pocket_Stacks_App SHALL restore the Image_Row and the `coverImageId` reference.
6. WHEN the owner opens the publish summary, THE Publisher SHALL count and show the cover photo among the photos that become public.
7. IF a cover and a Product share one Image_Id, THEN THE Publisher SHALL upload that photo once and count it once.
8. WHEN the owner confirms publish or update, THE Publisher SHALL upload the cover photo through the existing image endpoint with the same checks, and after an update SHALL delete from the Storefront_API every photo that no cover and no Product references.
9. THE Storefront_API SHALL raise the per-shop photo limit from 50 to 51, so that 50 Products with distinct photos and one cover fit, and SHALL keep every other photo check unchanged.
10. WHEN the owner unpublishes, THE Storefront_API SHALL delete the cover photo with all other photos of the shop.
11. THE public Storefront response SHALL include `coverImageId` and no photo bytes.
12. THE Pocket_Stacks_App SHALL remove `coverImageId` and its value from every Share_Link, order-form link, local Copy_Stack and server copy payload, through one named list of image keys shared by `stripImageIds` and the copy payload builder.
13. THE AI request SHALL contain no `coverImageId` key and no cover Image_Id value, in the browser and in `infra/handler.ts`.
14. WHEN the AI_Builder returns a Stack or a patch, THE AI sanitiser SHALL remove any `coverImageId` that the AI wrote, and for an edit of an existing Stack SHALL keep the Stack's existing `coverImageId` unchanged.
15. THE AI prompt SHALL not mention the cover photo as an editable field, and an AI `setStorefront` patch and its inverse SHALL keep the existing cover.
16. THE Pocket_Stacks_App SHALL log no Image_Id and no `coverImageId`.

### Requirement 5: Develop effect (P3, droppable)

**User Story:** As a shop visitor, I want photos to appear like a developing print, so that the shop feels tactile without slowing me down.

#### Acceptance Criteria

1. THE Dither_Function SHALL be a pure function that maps RGBA pixels, a width and a height to an output with the same width and height whose every pixel is black or white.
2. FOR ALL inputs, THE Dither_Function SHALL give the same output when called twice (deterministic).
3. THE Pocket_Stacks_App SHALL draw the dithered image on a canvas from the pixels of the loaded photo, with the canvas hidden from assistive technology and the normal `img` element left as the accessible element.
4. WHEN a photo first shows, THE StorefrontView SHALL show the dithered image and change it to the colour photo once in 900 ms or less, using `opacity` only, and SHALL not repeat the effect for that photo on re-render.
5. THE StorefrontView SHALL run at most one animation frame loop at a time for all photos on the page.
6. THE StorefrontView SHALL load each photo through one `img` element with `crossOrigin="anonymous"`, and draw the canvas from that element, so that opening a shop downloads each photo once.
7. THE Storefront_API photo read SHALL keep its existing `Access-Control-Allow-Origin` header for the app origin and its `Cache-Control: public, max-age=86400` and `ETag`, and this feature SHALL add no header, route or CORS rule.
8. IF the `crossOrigin` load fails, THEN THE StorefrontView SHALL load the photo once without `crossOrigin` and show it plain.
9. IF the canvas is unavailable, reading pixels throws, the image cannot be decoded, or the dither fails, THEN THE StorefrontView SHALL show the plain colour photo and no visible error.
10. WHERE the photo address is a `data:` or `blob:` address, THE StorefrontView SHALL apply the same effect and fallbacks.
11. WHILE Reduced_Motion is set and the Theme is not `classic`, THE StorefrontView SHALL show the colour photo at once with no dithered stage.
12. WHILE the Theme is `classic`, THE StorefrontView SHALL keep each photo dithered (Classic_Hold) and offer a button of at least 44 px by 44 px per photo, with a text label and `aria-pressed`, that switches that photo between 1-bit and colour.
13. WHILE Reduced_Motion is set and the Theme is `classic`, THE StorefrontView SHALL switch the photo with no movement.

### Requirement 6: A composition per theme (P4, droppable theme by theme)

**User Story:** As a shop owner, I want my theme to change how the page is composed, not only its colours, so that customers feel the kind of shop it is.

#### Acceptance Criteria

1. THE Theme_Registry SHALL give each Theme one Layout_Id: `classic` gets `stack`, `modern` gets `editorial`, `cafe` gets `menu`, `street` gets `poster`, `dark` gets `filmstrip`.
2. WHERE a Theme has no finished Composition, THE Theme_Registry SHALL keep that Theme's current `grid` or `list` Layout_Id and today's layout.
3. WHILE the Layout_Id is `stack`, THE StorefrontView SHALL show one Product card at a time with the Flip_Controller rules of Requirement 1 criteria 3 to 10 and 15 to 16, and SHALL offer a control "Show full list" that makes every Product card visible and interactive.
4. WHILE the Layout_Id is `editorial`, THE StorefrontView SHALL show a large cover and an index of Products.
5. WHILE the Layout_Id is `menu`, THE StorefrontView SHALL show a printed-menu layout with a dotted leader between each Product name and price.
6. WHILE the Layout_Id is `poster`, THE StorefrontView SHALL show oversized prices and a ticket-style frame per Product.
7. WHILE the Layout_Id is `filmstrip`, THE StorefrontView SHALL show full-bleed photos in a strip that scrolls inside its own region without scrolling the page sideways.
8. THE StorefrontView SHALL render every Composition from one set of content components, and SHALL not fork a component per Theme.
9. FOR ALL five Themes, THE StorefrontView SHALL render every Product, name, price, description, category and control (quantity stepper, order, cart, track) in the DOM in the same order (content invariance).
10. THE Customer_Page SHALL keep cart, checkout, order tracking and photos working in every Composition, with every control at least 44 px by 44 px and at least 16 px body text.
11. THE StorefrontView SHALL place text over a photo only on a solid surface that meets a Contrast_Ratio of 4.5 to 1.
12. THE Theme_Registry SHALL hold the Layout_Id as a fixed literal, THE StorefrontView SHALL use the Theme_Id only as a Theme_Registry key and never in a class name, selector or URL, and every literal style value SHALL stay in `themes.ts` so that the `customerPage.css` literal scan still passes.
13. THE Theme_Preview and THE landing theme demo SHALL draw the same Composition as the Customer_Page.
14. THE Customer_Page SHALL lay out without horizontal page scrolling from 320 px to 1440 px in every Composition.

### Requirement 7: Owner home as a deck (P5, droppable)

**User Story:** As a returning owner, I want my saved apps drawn as a fanned deck of cards, so that opening an app feels like picking up a card.

#### Acceptance Criteria

1. THE Home_Screen SHALL draw the saved apps as a Home_Deck of 1-bit cards, drawn in SVG or CSS, each showing the app name.
2. THE Home_Deck SHALL keep list semantics: a list of items in the same order as today, each opened by a control of at least 44 px by 44 px.
3. WHEN the owner opens an app from the Home_Deck, THE Pocket_Stacks_App SHALL open it with the Flip animation of Requirement 1 criteria 15 and 16.
4. THE Home_Screen SHALL keep backup, restore, the Order alerts panel, the alert badge, the dashboard and the chat box unchanged in behaviour.
5. THE Home_Deck SHALL make every saved app reachable with zero apps, one app and 50 or more apps, from 320 px to 1440 px without horizontal page scrolling.
6. WHERE the Home_Deck does not ship, THE Home_Screen SHALL stay as it is today.

### Requirement 8: Superseded criteria, steering and credits (must ship with P1 and P2)

**User Story:** As a maintainer, I want the replaced rules and the steering documents stated plainly, so that no old rule contradicts the new interface.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL treat these `landing-alerts-remix` criteria as superseded by Requirements 1 and 2: 1.2, 1.3, 1.4, 1.5, 1.7, 1.9, 2.1, 2.2, 2.5, 2.6, 2.7 (emoji as art), 3.1 to 3.9 (the subject "Hero" becomes the Build_Box Card; behaviour kept), 4.1 to 4.9 (Phone_Mockup, retired), 6.3, 6.4, 6.5, 6.6, 6.8, 6.10 (retargeted to the new Cards), 8.1 and 8.2 (smooth scrolling part).
2. THE Pocket_Stacks_App SHALL keep these `landing-alerts-remix` criteria in force: 1.1, 1.6, 1.8, 1.10 to 1.12, 2.3 (font rule except as Requirement 2.11 changes headings), 2.8, 2.9, 5.1 to 5.4 and 5.6 to 5.11, 6.1, 6.2, 6.7, 6.9, 7.1 to 7.5, 8.3 to 8.8, 8.10 to 8.13 and Requirements 9 to 15.
3. THE Pocket_Stacks_App SHALL treat these `landing-themes-photos` criteria as superseded: 1.10, 1.11 (privacy word limit becomes 25 words), 4.3, 4.14, 4.15 (grid and list become Layout_Ids), 9.14, 10.14 and 13.12 (emoji fallback becomes the Drawn_Pattern), and 12.11 (limit 50 becomes 51).
4. THE Pocket_Stacks_App SHALL treat these `storefront-themes.md` rules as superseded: the Layout and Header columns of the theme table, the sentence that Grid shows at least two cards per row at 360 px, the sentence that List shows photo or emoji beside the text, and the "each at most 300 ms" motion rule for the Develop_Effect only (900 ms).
5. THE Pocket_Stacks_App SHALL keep every other criterion of both specs and of `storefront-themes.md` in force, including content invariance, WCAG AA, 44 px targets and the Theme_Id key rule.
6. WHEN the work is done, THE project SHALL update `.kiro/steering/retro-style.md`, `storefront-themes.md`, `product.md`, `security.md`, `stack-schema.md` and `tech.md` to describe the Landing_Stack, Layout_Ids, `coverImageId`, `schemaVersion` 5, the retired emoji input, the canvas and CORS rule, the 51-photo limit and the new folders.
7. WHEN the project updates `retro-style.md`, THE project SHALL keep the text that `src/repoScans.test.ts` requires: the word Classic, the phrases "app shell", "landing page", "SHOP editor", "sheets", "bottom bar" and "More menu", the sentence "not bound by the retro palette", and a `fileMatchPattern` containing `src/landing/**`, `src/storefront/theme/themes.ts` and `src/ui/**`.
8. WHEN the project updates `storefront-themes.md`, THE project SHALL keep each canonical id in backticks and the words "CSS variable", "Layout", "Header", "WCAG AA", "44 px", "prefers-reduced-motion", "Legacy" and "fallback", and a `fileMatchPattern` containing `src/storefront/theme/**`.
9. THE project SHALL update only these existing tests, each for the criterion named, and SHALL not weaken any privacy, security or accessibility assertion:
   - `src/landing/page/landingPage.test.ts`: section order and Header links (1.2, 1.5), Phone_Mockup groups (4.x), palette contrast (palette changes), reduced-motion Phone_Mockup test.
   - `src/storefront/sourceScans.test.ts`: the Phone_Mockup content scan (4.3, retargeted to the demo Card) and the landing file lists.
   - `src/storefront/theme/themes.test.ts` and `themePicker.render.test.ts`: layout and header assertions (4.3, 4.14, 4.15).
   - `src/storefront/customerPage/customerPage.property.test.ts`, `src/ui/shopPhotoThemeFlow.integration.test.ts`, `src/storefront/shopEditor.test.ts`, `src/schema/storefrontRoundTrip.property.test.ts`: emoji fallback and emoji input (9.14, 10.14, 13.12).
   - `src/ui/rewind.test.ts` (about lines 163-176): the assertion that the donut emoji appears in the Rewind preview, which breaks when the Drawn_Pattern replaces emoji (9.14, 10.14, 13.12).
   - `src/storefront/server/images.property.test.ts`: the 50-photo cap (12.11), now 51.
   - `src/ai/` tests and `src/photos/` tests: extended for `coverImageId`, not relaxed.
10. THE project SHALL list in `CREDITS.md` every new asset with an open licence, shall add no raster file, no remote asset and no copied font, icon or artwork, and SHALL write no trademarked name of the 1987 product in any file, describing it only as "1980s personal card software".
11. THE project SHALL keep `.kiro/specs/living-stack/` in version control.

### Requirement 9: Platform rules for every part

**User Story:** As a shop owner and a visitor, I want the new interface to work offline, on small screens and with assistive technology, so that nothing that works today breaks.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL meet WCAG 2.x AA, targets of at least 44 px by 44 px, body text of at least 16 px, a visible focus outline, and a usable layout from 320 px to 1440 px, in every part of this feature.
2. WHILE Reduced_Motion is set, THE Pocket_Stacks_App SHALL show the final state of every animation of this feature with no movement.
3. THE Pocket_Stacks_App SHALL animate with CSS `transform` and `opacity` only, apart from the canvas draw of Requirement 5.
4. WHILE the device is offline, THE Pocket_Stacks_App SHALL show the Landing_Stack, the Home_Deck and cached Demo_Shop content, and SHALL keep stacks, backups and local photos working.
5. THE Pocket_Stacks_App SHALL keep existing stacks, backups, version history and published shops working without user action after the schema change.
6. THE Pocket_Stacks_App SHALL add no runtime dependency and no Storefront_API route.
7. THE Pocket_Stacks_App SHALL keep the Content_Security_Policy for scripts, fonts and styles unchanged.
8. THE Pocket_Stacks_App SHALL draw all art in SVG, CSS or canvas and ship no raster file.

### Requirement 10: Verification and handoff

**User Story:** As the project owner, I want proof that the work passes the project's checks and a clear list of what only I can test, so that nothing is marked done without evidence.

#### Acceptance Criteria

1. WHEN P2 is complete, THE developer SHALL run `npm test`, `npx tsc -b`, `npm run build` and `npm run lint`, and SHALL fix every failure before P3, P4 or P5 starts.
2. WHEN all work is complete, THE developer SHALL run the same four commands again and report each result.
3. THE project SHALL include a fast-check property test for each of the four correctness properties below, none optional.
4. THE developer SHALL list the manual checks on a real phone for the user: swipe and edge taps, flipping inside a text field, microphone, offline start, Reduced_Motion, the Develop_Effect on a published shop, the Classic toggle, each Composition at 320 px, and the Home_Deck.
5. THE developer SHALL NOT mark a manual check as done.
6. THE developer SHALL NOT deploy, commit or push.

## Correctness Properties for Property-Based Testing

These properties are mandatory. The design and task phases SHALL include a fast-check test for each.

1. **Flip stays in range and inverts**: FOR ALL stack sizes from 5 to 7 (and the Classic and Home_Deck sizes) and all flip sequences, the Card_Index stays from 0 to n-1, and a next Flip followed by a previous Flip returns to the same Card (Requirement 1 criteria 3, 4; Requirement 6 criterion 3).
2. **The cover never leaks and always survives backup**: FOR ALL Stacks with a `coverImageId`, a Share_Link, an order-form link, a local copy, a server copy payload and an AI request contain neither the key `coverImageId` nor its value, and a Backup_File round trip restores the cover and its Image_Row (Requirement 4 criteria 5, 12 to 14).
3. **Dither output is 1-bit, deterministic and size-preserving**: FOR ALL pixel arrays with their width and height, every output pixel is black or white, two calls give equal output, and the output has the input width and height (Requirement 5 criteria 1, 2).
4. **Five themes, one content**: FOR ALL Storefronts, the five Themes render the same Products, prices and controls in the same DOM order (Requirement 6 criterion 9).
