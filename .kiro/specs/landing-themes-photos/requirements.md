# Requirements Document

## Introduction

This feature gives Pocket Stacks a first-visit landing page, five storefront themes, optional product photos and a cleaner mobile toolbar.

- **Landing page.** A first-time visitor sees a headline, a big text box with a microphone, example chips, a gallery of four ready-made businesses that open in one tap, a three-step "how it works" and a short privacy note. A returning user sees their apps and the dashboard first.
- **Storefront themes.** A published storefront can use one of five themes: Classic 1-bit, Modern Clean, Warm Café, Bold Street and Dark Pro. Each theme has its own colours, fonts, card shape, layout, header style and subtle animations, all built on CSS custom properties. The owner picks a theme in SHOP with a live preview, and the AI picks a suitable theme and can change it by chat. The existing theme ids `default`, `warm` and `dark` keep working.
- **Product photos.** An owner can add one optional photo per product. The photo is resized and compressed on the device, stored in IndexedDB outside the stack JSON, and uploaded to the cloud only when the product is published. Emoji remains the fallback.
- **View-only customers.** The public page lets customers view products and place orders. It has no editing controls.
- **Mobile polish.** The owner toolbar becomes a bottom bar with a "More" menu.
- **Assets and steering.** All art and fonts are original or open-licensed and listed in `CREDITS.md`. The retro style steering document now covers the Classic theme and the builder's own identity. Storefronts have their own themes.

This feature extends the golden rule only as far as published storefronts already do. Photos reach the cloud only for products on a storefront the owner publishes, and are deleted on unpublish. Stacks, records, bills, backups, version history and AI prompts stay on the device. The AI never receives photos.

## Glossary

- **Pocket_Stacks_App**: The installable progressive web app used by the shop owner (the builder).
- **Stack**: The JSON description of an app, validated by the Stack_Schema.
- **Stack_Schema**: The Zod schema in `src/schema/` that validates Stacks, Storefronts, Products and patches.
- **Storefront**: The optional section of a Stack holding shop details, a Theme_Id and up to 50 Products.
- **Product**: An item in a Storefront. A Product may hold an Image_Id.
- **Landing_Page**: The first-visit screen of the Pocket_Stacks_App described in Requirement 1.
- **Home_Screen**: The owner's screen listing their apps with the Home_Dashboard and the chat box.
- **Home_Dashboard**: The owner's summary of new orders, today's sales and unpaid total.
- **Returning_Flag**: A row in the `settings` table of IndexedDB that marks a device as used before.
- **Starter_Stack**: A Stack shipped with the app as JSON in `src/stacks/`.
- **Gallery**: The four Starter_Stacks shown on the Landing_Page: café, tailor, salon and grocery.
- **Build_Box**: The text input with a microphone button on the Landing_Page, which sends the owner's words to the AI_Builder.
- **Example_Chip**: A tappable suggestion on the Landing_Page that fills the Build_Box.
- **AI_Builder**: The component that turns user words into Stacks and patch operations through the AI_Route.
- **AI_Route**: The Lambda route in `infra/handler.ts` that calls the Google Gemini REST API.
- **Theme**: One of the five storefront looks, defined as a typed entry in the Theme_Registry.
- **Theme_Id**: The identifier string stored in `Storefront.themeId`.
- **Theme_Registry**: The single static map in `src/storefront/theme/` from canonical Theme_Id to Theme definition. It is the only file with literal style values for the Customer_Page.
- **Canonical_Theme_Id**: One of `classic`, `modern`, `cafe`, `street`, `dark`.
- **Legacy_Theme_Id**: One of `default`, `warm`, `dark`, as used before this feature.
- **Fallback_Theme**: The Modern Clean Theme, used when a Theme_Id is unknown.
- **CSS_Variables**: CSS custom properties through which a Theme supplies colours, fonts, spacing, radii, shadows, motion durations and sizes.
- **Theme_Layout**: The product list arrangement of a Theme, either `grid` or `list`.
- **Header_Style**: The shop header arrangement of a Theme.
- **Customer_Page**: The public web page opened from the Public_Link.
- **Public_Link**: The URL of the form `?s=<slug>` that opens the Customer_Page.
- **Tracking_Page**: The public page that shows the status of one Order.
- **Customer_Bundle**: The JavaScript and CSS loaded when the Customer_Page opens.
- **Theme_Picker**: The control in the SHOP editor for choosing a Theme.
- **Theme_Preview**: The live preview of the Customer_Page inside the SHOP editor.
- **SHOP_Editor**: The owner's sheet for editing the Storefront (`src/ui/ShopEditor.tsx`).
- **Photo_Pipeline**: The on-device code that reads a chosen picture, resizes it, compresses it and strips metadata.
- **Photo_Blob**: The output of the Photo_Pipeline, a WebP or JPEG image.
- **Image_Id**: A random identifier of at least 16 bytes, encoded as base64url (22 to 64 characters), that links a Product to a stored photo.
- **Image_Store**: The `images` table in IndexedDB holding Photo_Blobs.
- **Image_Row**: One row of the Image_Store: Image_Id, stackId, Photo_Blob, MIME type, width, height, byte size and creation time.
- **Photo_In_Use**: A photo whose Image_Id is held by a Product of the Storefront being published.
- **Publisher**: The part of the Pocket_Stacks_App that publishes, updates and unpublishes a Storefront and uploads Photos_In_Use.
- **Storefront_API**: The backend HTTP API (one HTTP API Gateway, one Lambda on Node 22) that serves storefronts, orders and photos.
- **Owner_Token**: The random secret returned by publish and kept only in IndexedDB.
- **Owner_Endpoint**: Any Storefront_API endpoint that requires an Owner_Token.
- **Image_Endpoint**: One of the Storefront_API routes `PUT`, `DELETE` and `GET /storefronts/:slug/images/:imageId`.
- **Image_Item**: The Order_Store item that holds one uploaded photo, keyed by slug and Image_Id.
- **Order_Store**: The single on-demand DynamoDB table.
- **Magic_Bytes**: The leading bytes of a file that identify its type: `FF D8 FF` for JPEG, and `RIFF` at offset 0 plus `WEBP` at offset 8 for WebP.
- **Image_Rate_Limiter**: The part of the Storefront_API that limits Image_Endpoint writes per client IP and per shop.
- **Local_Dev_API**: The in-memory implementation of the Storefront_API contract, with state in `localStorage`.
- **Memory_Adapter**: The in-memory `OrderStoreAdapter` used by the Local_Dev_API and tests.
- **Dynamo_Adapter**: The DynamoDB `OrderStoreAdapter` in `infra/server/ddbAdapter.ts`.
- **Backup_File**: The file produced by the Pocket_Stacks_App backup feature.
- **Share_Link**: A link or payload that carries a Stack's structure to another person.
- **Content_Security_Policy**: The CSP applied to the app and the Customer_Page by `buildCsp` in `vite.config.ts`.
- **SAM_Template**: `infra/template.yaml`.
- **Owner_Toolbar**: The row of actions shown on a Stack screen in the Pocket_Stacks_App.
- **Bottom_Bar**: The Owner_Toolbar fixed to the bottom of the viewport.
- **More_Menu**: The menu opened by the "More" button on the Bottom_Bar.
- **Chat_Drawer**: The AI chat panel fixed to the bottom of the Stack screen.
- **Classic_Style**: The 1-bit black-and-white look defined in `retro-style.md`, used by the Classic Theme and by the builder's own identity (app shell, Landing_Page, SHOP_Editor, sheets and Bottom_Bar).
- **Steering_Docs**: The files in `.kiro/steering/`.
- **Credits_File**: `CREDITS.md`.
- **Web_Crypto**: The `crypto.subtle` and `crypto.getRandomValues` APIs available in the browser and the Node 22 Lambda runtime.
- **Migration**: A function in `src/schema/migrations.ts` that converts a Stack of an older `schemaVersion` to the current one.
- **Slug**: The unique public identifier of a published Storefront.
- **Token_Hash**: The SHA-256 hash of the Owner_Token, the only form the Storefront_API stores.
- **Sticky_Cart_Bar**: The bar fixed to the bottom of the Customer_Page showing the cart count and total.
- **Order**: A customer request placed on the Customer_Page.
- **Forked_Stack**: A Stack created on another device from a Share_Link.
- **Contrast_Ratio**: The WCAG 2.x relative luminance contrast ratio between two colours.

## Requirements

### Requirement 1: Landing page for first-time visitors

**User Story:** As a first-time visitor, I want to understand in a few seconds what Pocket Stacks does and start by saying what my business does, so that I get an app and a shop without learning anything first.

#### Acceptance Criteria

1. WHILE the Returning_Flag is absent, THE Pocket_Stacks_App SHALL show the Landing_Page instead of the Home_Screen.
2. THE Landing_Page SHALL show the headline "Say what your business does. Get your app and shop." as the page's only `h1` element.
3. THE Landing_Page SHALL show the Build_Box with a visible label, a placeholder that gives one example sentence, a send button, and a microphone button.
4. WHERE the browser provides speech recognition, THE Landing_Page SHALL enable the microphone button to fill the Build_Box with the spoken words.
5. IF the browser provides no speech recognition, THEN THE Landing_Page SHALL hide the microphone button and leave typing available.
6. THE Landing_Page SHALL show at least four Example_Chips, each with plain-English text of at most 120 characters.
7. WHEN the visitor taps an Example_Chip, THE Landing_Page SHALL put the chip text in the Build_Box, move focus to the Build_Box and send nothing to the AI_Builder.
8. WHEN the visitor sends the Build_Box content, THE Landing_Page SHALL pass the words to the AI_Builder through the existing create flow.
9. THE Landing_Page SHALL show the Gallery described in Requirement 3.
10. THE Landing_Page SHALL show a "how it works" section of exactly three numbered steps: say what you do, get your app and your shop, share the link on WhatsApp.
11. THE Landing_Page SHALL show a privacy note of at most 30 words that states that records stay on the phone and that only a shop the owner publishes goes online.
12. THE Landing_Page SHALL state in the privacy note that no account is needed.
13. THE Landing_Page SHALL use the Classic_Style, built on the CSS custom properties in `src/styles/theme.css`.
14. THE Landing_Page SHALL lay out without horizontal scrolling at viewport widths from 320 pixels upward.
15. THE Landing_Page SHALL give every button, chip and link a tap target of at least 44 pixels in height and width.
16. THE Landing_Page SHALL use body text of at least 16 pixels.
17. WHILE the device is offline, THE Landing_Page SHALL keep the Gallery usable and show the existing offline message "Offline: using works, AI editing paused." in place of an AI error.
18. IF the Build_Box content is empty, THEN THE Landing_Page SHALL keep the send button disabled.
19. WHERE the visitor has a Share_Link or an order-form link open, THE Pocket_Stacks_App SHALL show that link's screen before the Landing_Page.
20. THE Landing_Page SHALL make no network request when it loads.
21. WHERE the visitor has set `prefers-reduced-motion: reduce`, THE Landing_Page SHALL show no animation.

### Requirement 2: Returning users see their apps first

**User Story:** As a returning user, I want to land on my apps and my dashboard, so that I can get back to work without scrolling past an introduction.

#### Acceptance Criteria

1. WHEN the Pocket_Stacks_App opens and the Returning_Flag is present, THE Pocket_Stacks_App SHALL show the Home_Screen with the app list and the Home_Dashboard above any other content.
2. WHEN the visitor opens a Gallery business, builds an app, adds a shared Stack or restores a Backup_File, THE Pocket_Stacks_App SHALL set the Returning_Flag.
3. WHEN the visitor taps a "See my apps" link on the Landing_Page, THE Pocket_Stacks_App SHALL set the Returning_Flag and show the Home_Screen.
4. WHEN the Pocket_Stacks_App opens on a device that has any Stack other than an unchanged Starter_Stack, any record, any bill or any publication and has no Returning_Flag, THE Pocket_Stacks_App SHALL set the Returning_Flag before the first screen is drawn.
5. THE Pocket_Stacks_App SHALL keep the Returning_Flag in the `settings` table of IndexedDB and send it nowhere.
6. WHEN the owner restores a Backup_File, THE Pocket_Stacks_App SHALL keep the restored Returning_Flag state consistent with the restored data.
7. THE Home_Screen SHALL keep the chat box so that a returning user can still build a new app.

### Requirement 3: Gallery of four ready-made businesses

**User Story:** As a visitor, I want to open a ready-made business with one tap, so that I can see a working app and shop before I describe my own.

#### Acceptance Criteria

1. THE Gallery SHALL contain exactly four Starter_Stacks: a café, a tailor, a salon and a grocery.
2. THE Gallery SHALL show for each business a name, a one-line description and a simple original emoji or drawn icon.
3. THE Pocket_Stacks_App SHALL ship the salon and grocery Starter_Stacks as JSON in `src/stacks/`, next to the existing café and tailor Starter_Stacks.
4. THE Pocket_Stacks_App SHALL validate every Starter_Stack with the Stack_Schema in an automated test.
5. THE Starter_Stack of each Gallery business SHALL contain a Storefront with between 4 and 12 available Products, a Canonical_Theme_Id and an `INR` currency.
6. THE Starter_Stack of each Gallery business SHALL leave `storefront.whatsapp` empty and hold no phone number.
7. THE Starter_Stack of each Gallery business SHALL hold no Image_Id.
8. WHEN the visitor taps a Gallery business, THE Pocket_Stacks_App SHALL install that Starter_Stack if it is not yet on the device and open it, using one tap and no network request.
9. WHEN the visitor taps a Gallery business that is already installed, THE Pocket_Stacks_App SHALL open the existing copy and create no second copy.
10. FOR ALL sequences of N taps (N from 1 to 10) on one Gallery business, THE Image_Store and the `stacks` table SHALL hold exactly one copy of that business (idempotence property).
11. IF installing a Starter_Stack fails, THEN THE Pocket_Stacks_App SHALL show a short message and keep the Landing_Page open.

### Requirement 4: Five storefront themes

**User Story:** As a shop owner, I want my storefront to look like my kind of business, so that customers feel it is mine.

#### Acceptance Criteria

1. THE Theme_Registry SHALL define exactly five Themes with the Canonical_Theme_Ids `classic`, `modern`, `cafe`, `street` and `dark`, shown to owners as "Classic 1-bit", "Modern Clean", "Warm Café", "Bold Street" and "Dark Pro".
2. THE Theme_Registry SHALL define for each Theme its own colours, heading font, body font, card shape (radius, border width and shadow), Theme_Layout, Header_Style and animation durations.
3. THE Theme_Registry SHALL set the Theme_Layout of each Theme to `grid` or `list`, and at least one Theme SHALL use `list` and at least one SHALL use `grid`.
4. THE Theme_Registry SHALL give the five Themes at least three different Header_Styles.
5. THE Theme_Registry SHALL give the five Themes five distinct values of the primary colour variable.
6. THE Classic Theme SHALL follow the Classic_Style: black on white, 2px solid black borders, square cards, a hard offset shadow without blur, and the Silkscreen font for headings.
7. THE Customer_Page and THE Tracking_Page SHALL take every colour, font, spacing, radius, shadow, size and duration from CSS_Variables, and use no literal style value outside the Theme_Registry.
8. WHEN the Customer_Page loads a Storefront, THE Customer_Page SHALL apply the CSS_Variables, the Theme_Layout and the Header_Style of the Theme that matches the resolved Theme_Id.
9. THE Customer_Page SHALL use the Theme_Id only as a key into the Theme_Registry, and never in a CSS string, class name, selector or URL.
10. THE Theme_Registry SHALL provide the same set of CSS_Variable names for every Theme.
11. THE Theme_Registry SHALL load every Theme font from files shipped inside the app, with `font-display: swap`, and request no font from any other origin.
12. THE Customer_Bundle SHALL load only the font files of the resolved Theme, and not the fonts of the other four Themes.
13. THE Customer_Page SHALL lay out without horizontal scrolling at viewport widths from 320 pixels upward under every Theme.
14. WHILE the Customer_Page uses a Theme with `list` Theme_Layout, THE Customer_Page SHALL show one Product per row with the photo or emoji beside the text.
15. WHILE the Customer_Page uses a Theme with `grid` Theme_Layout, THE Customer_Page SHALL show at least two Product cards per row at a viewport width of 360 pixels.
16. FOR ALL five Themes, rendering the Customer_Page with the same Storefront SHALL show the same text content, the same Products, the same prices and the same controls (content invariance property).

### Requirement 5: Theme accessibility and motion

**User Story:** As a customer with low vision, a motion sensitivity or a large thumb, I want every shop to be readable, calm and easy to tap, so that I can order without trouble.

#### Acceptance Criteria

1. FOR ALL Themes, THE Theme_Registry SHALL give body text on the page background, body text on the card surface, muted text on the card surface, and text on the primary colour a Contrast_Ratio of at least 4.5 to 1.
2. FOR ALL Themes, THE Theme_Registry SHALL give borders of input fields and the focus outline a Contrast_Ratio of at least 3 to 1 against the adjacent colour.
3. FOR ALL Themes, THE Theme_Registry SHALL give large text (at least 24 pixels, or 18.66 pixels bold) a Contrast_Ratio of at least 3 to 1.
4. THE Pocket_Stacks_App SHALL compute the Contrast_Ratio of every required colour pair of every Theme in an automated test that fails when a ratio is below its limit.
5. THE Customer_Page SHALL give every button, stepper control, link, Sticky_Cart_Bar and form field a tap target of at least 44 pixels in height and width under every Theme.
6. THE Customer_Page SHALL use body text of at least 16 pixels under every Theme.
7. THE Customer_Page SHALL show a visible focus outline on every focusable element under every Theme.
8. THE Customer_Page SHALL limit animation to subtle effects of at most 300 milliseconds each: a fade or small rise of product cards on first show, a press feedback on buttons, and a change of the cart count.
9. WHERE the visitor has set `prefers-reduced-motion: reduce`, THE Customer_Page SHALL set every animation and transition duration to zero and show no moving element.
10. THE Customer_Page SHALL convey the status of an Order, an unavailable Product and an error with text in addition to colour.
11. THE Customer_Page SHALL show each Product photo with alternative text equal to the Product name.
12. WHEN a theme duration variable is set to zero, THE Customer_Page SHALL render the final state of each animated element without a flash of the starting state.

### Requirement 6: Legacy theme ids and schema migration

**User Story:** As a shop owner with an existing storefront, I want my shop to keep working after the update, so that nothing breaks for my customers.

#### Acceptance Criteria

1. THE Theme_Registry SHALL map the Legacy_Theme_Id `default` to the `modern` Theme, `warm` to the `cafe` Theme and `dark` to the `dark` Theme.
2. WHEN the Customer_Page or the Theme_Preview resolves a Theme_Id that is a Legacy_Theme_Id, THE Theme_Registry SHALL return the mapped Theme.
3. IF a Theme_Id is neither a Canonical_Theme_Id nor a Legacy_Theme_Id, THEN THE Theme_Registry SHALL return the Fallback_Theme.
4. IF a Theme_Id is `__proto__`, `constructor`, `toString` or any other inherited object key, THEN THE Theme_Registry SHALL return the Fallback_Theme.
5. FOR ALL strings, THE Theme_Registry SHALL return a Theme that exists in the five Themes (total resolution property).
6. THE Stack_Schema SHALL keep `themeId` as a non-empty string of at most 100 characters so that old published storefronts and old Stacks stay valid.
7. THE Stack_Schema SHALL increase `schemaVersion` by one from its current value.
8. WHEN the Pocket_Stacks_App loads a Stack of an older `schemaVersion`, THE Migration SHALL rewrite `storefront.themeId` from a Legacy_Theme_Id to its Canonical_Theme_Id and leave every other field unchanged.
9. WHEN the Migration converts a Stack that has no Storefront, THE Migration SHALL produce a valid Stack without a Storefront.
10. FOR ALL valid Stacks of an older `schemaVersion`, migrating and then validating SHALL produce a valid Stack whose data other than `themeId` and `schemaVersion` equals the original data (migration property).
11. WHEN the Storefront_API serves a storefront published before this feature, THE Storefront_API SHALL return the stored Theme_Id unchanged and leave resolution to the client.

### Requirement 7: Theme picker with live preview in SHOP

**User Story:** As a shop owner, I want to try each theme on my own products before I save, so that I can choose the one I like.

#### Acceptance Criteria

1. THE SHOP_Editor SHALL show the Theme_Picker with one option for each of the five Themes, each with its display name and a small colour swatch.
2. THE Theme_Picker SHALL behave as a single-choice group that works with touch, mouse and keyboard, with a visible selected state.
3. THE Theme_Picker SHALL give each option a tap target of at least 44 pixels in height and width.
4. WHEN the owner selects a Theme, THE Theme_Preview SHALL redraw with that Theme within 200 milliseconds and without a network request.
5. THE Theme_Preview SHALL render the same Customer_Page components that the public page uses, with the unsaved shop name, tagline and Products of the SHOP_Editor draft.
6. WHERE a Product holds an Image_Id, THE Theme_Preview SHALL show that Product's photo from the Image_Store.
7. THE Theme_Preview SHALL apply its CSS_Variables to the preview container only, so that the SHOP_Editor and the rest of the Pocket_Stacks_App keep the Classic_Style.
8. THE Theme_Preview SHALL fit a viewport width of 320 pixels without horizontal scrolling and SHALL be scrollable inside the sheet.
9. WHEN the owner taps Save in the SHOP_Editor, THE SHOP_Editor SHALL save the chosen Theme_Id with the other Storefront changes as one `setStorefront` patch and one Undo step.
10. IF the owner closes the SHOP_Editor without saving, THEN THE SHOP_Editor SHALL keep the previously saved Theme_Id.
11. WHEN a Storefront holds a Legacy_Theme_Id, THE Theme_Picker SHALL show the mapped Canonical_Theme_Id as selected.
12. WHEN the owner saves a changed Theme_Id for a published Storefront, THE Pocket_Stacks_App SHALL tell the owner that the change goes live after the next Publish update.

### Requirement 8: AI picks and changes the theme

**User Story:** As a shop owner, I want the AI to choose a fitting look and to change it when I ask in chat, so that I do not have to browse settings.

#### Acceptance Criteria

1. THE AI_Builder SHALL describe the five Canonical_Theme_Ids and a one-line use of each in the prompt it sends to the AI_Route.
2. WHEN the AI_Builder creates a Stack with a Storefront, THE AI_Builder SHALL set `themeId` to one of the five Canonical_Theme_Ids chosen to suit the business described by the user.
3. WHEN the user asks in chat to change the look of the shop, THE AI_Builder SHALL return a `setStorefront` patch that changes only `themeId` and keep the other Storefront fields unchanged.
4. IF the AI returns a Theme_Id that is not a Canonical_Theme_Id, THEN THE AI_Builder SHALL replace it with the Fallback_Theme's Canonical_Theme_Id before validation and accept the rest of the response.
5. IF the AI returns a Legacy_Theme_Id, THEN THE AI_Builder SHALL replace it with the mapped Canonical_Theme_Id.
6. THE AI_Builder SHALL provide an inverse for every theme change so that Undo restores the previous `themeId` exactly.
7. THE AI_Builder SHALL send to the AI_Route only the user's words and the Stack structure, with no Image_Id, no photo data and no records.
8. WHEN the AI returns a `setStorefront` patch or a create response, THE AI_Builder SHALL keep the existing `imageId` of every Product whose `id` is unchanged and drop any `imageId` the AI invented.
9. WHEN the AI_Builder shows the result of a theme change, THE AI_Builder SHALL name the new Theme in its confirmation message.
10. FOR ALL AI `themeId` values of any string, THE AI_Builder SHALL produce a Storefront whose Theme_Id is a Canonical_Theme_Id (sanitising property).

### Requirement 9: Optional product photo

**User Story:** As a shop owner, I want to add a photo to a product by taking a picture or choosing one, so that customers see what I sell without my phone storage or data filling up.

#### Acceptance Criteria

1. THE SHOP_Editor SHALL offer on each Product a "Take photo" control and a "Choose photo" control, each with a tap target of at least 44 pixels.
2. WHEN the owner takes or chooses a picture, THE Photo_Pipeline SHALL decode the picture on the device and make no network request.
3. THE Photo_Pipeline SHALL apply the picture's orientation before it removes metadata, so that the saved photo appears upright.
4. THE Photo_Pipeline SHALL scale the picture so that neither side exceeds 600 pixels and keep the aspect ratio, and SHALL NOT enlarge a smaller picture.
5. WHERE the browser can encode WebP, THE Photo_Pipeline SHALL encode the Photo_Blob as `image/webp`.
6. IF the browser cannot encode WebP, THEN THE Photo_Pipeline SHALL encode the Photo_Blob as `image/jpeg`.
7. THE Photo_Pipeline SHALL produce a Photo_Blob of at most 40 KB (40,960 bytes) by lowering the encoder quality step by step and then the pixel size, with a minimum side of 160 pixels.
8. IF no encoding of the picture reaches 40 KB at the minimum size, THEN THE Photo_Pipeline SHALL reject the picture with a short message and store nothing.
9. THE Photo_Pipeline SHALL produce a Photo_Blob that holds no EXIF, XMP, IPTC, ICC profile, GPS or thumbnail data.
10. IF the chosen file is not a decodable image, THEN THE Photo_Pipeline SHALL show a short message and store nothing.
11. IF the chosen file is larger than 15 MB, THEN THE Photo_Pipeline SHALL reject the file before decoding and show a short message.
12. WHEN the Photo_Pipeline succeeds, THE SHOP_Editor SHALL show a thumbnail of the photo on the Product and offer "Remove photo".
13. WHEN the owner taps "Remove photo", THE SHOP_Editor SHALL clear the Product's Image_Id in the draft.
14. WHILE a Product holds no Image_Id, THE Customer_Page, THE Theme_Preview and THE SHOP_Editor SHALL show the Product's emoji, or a neutral placeholder when the emoji is empty.
15. THE SHOP_Editor SHALL keep the photo optional, so that saving and publishing work for Products with no photo.
16. THE Photo_Pipeline SHALL keep the size limits of this requirement in named constants shared with the Image_Endpoints.
17. FOR ALL valid pictures, the Photo_Blob SHALL have a longest side of at most 600 pixels, a size of at most 40,960 bytes, a MIME type of `image/webp` or `image/jpeg`, and Magic_Bytes that match its MIME type (output invariant property).

### Requirement 10: Local photo storage, backup and sharing

**User Story:** As a shop owner, I want my photos stored safely on my phone and kept out of my app's data, so that backups, undo and sharing stay small and private.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL store each Photo_Blob in the Image_Store as an Image_Row and never inside the Stack JSON.
2. THE Pocket_Stacks_App SHALL add the Image_Store through a new Dexie version with an upgrade path that leaves existing tables unchanged.
3. THE Stack_Schema SHALL accept an optional `imageId` on each Product, restricted to the Image_Id format of 22 to 64 characters from `A-Z a-z 0-9 _ -`.
4. THE Stack_Schema SHALL reject a Product `imageId` that holds a URL, a `data:` string or any character outside the Image_Id format.
5. THE Pocket_Stacks_App SHALL generate each Image_Id from at least 16 bytes produced by Web_Crypto.
6. THE Pocket_Stacks_App SHALL keep an Image_Row while any saved version of its Stack references its Image_Id, so that Undo and version history can restore the photo.
7. WHEN no saved version of a Stack references an Image_Id, THE Pocket_Stacks_App SHALL delete that Image_Row.
8. WHEN the owner deletes a Stack, THE Pocket_Stacks_App SHALL delete the Image_Rows of that Stack.
9. WHEN the Pocket_Stacks_App creates a Backup_File, THE Pocket_Stacks_App SHALL include the Image_Rows that its Stacks reference, with each Photo_Blob encoded as base64.
10. WHEN the Pocket_Stacks_App restores a Backup_File, THE Pocket_Stacks_App SHALL validate each Image_Row with Zod, check its size against 40,960 bytes, check its Magic_Bytes against its MIME type, and reject the file when any row fails.
11. WHEN the Pocket_Stacks_App restores a Backup_File made before this feature, THE Pocket_Stacks_App SHALL restore it without Image_Rows and without error.
12. FOR ALL valid sets of Image_Rows, creating a Backup_File and then restoring it SHALL produce Image_Rows equal to the originals (backup round-trip property).
13. WHEN the Pocket_Stacks_App creates a Share_Link, an order-form link or a Forked_Stack, THE Pocket_Stacks_App SHALL exclude every Image_Id and every photo.
14. IF a Product references an Image_Id that has no Image_Row, THEN THE Pocket_Stacks_App SHALL show the Product's emoji and make no error visible to the owner.
15. IF IndexedDB rejects a write because storage is full, THEN THE Pocket_Stacks_App SHALL keep the previous Product state and show a message that the photo could not be saved.

### Requirement 11: Upload photos in use when publishing

**User Story:** As a shop owner, I want only the photos of my published products to go online, so that nothing else leaves my phone.

#### Acceptance Criteria

1. WHEN the owner opens the publish summary, THE Publisher SHALL list the number of photos that will become public and show a small thumbnail of each.
2. WHEN the owner opens the publish summary, THE Publisher SHALL state that photos of products in the shop become public and are removed when the shop is unpublished.
3. WHILE the owner has not confirmed the publish summary, THE Publisher SHALL send no photo to the Storefront_API.
4. WHEN the owner confirms publish or update, THE Publisher SHALL upload only the Photos_In_Use and no other Image_Row.
5. THE Publisher SHALL treat a Product whose `available` flag is false as holding a Photo_In_Use when the Product is part of the published Storefront.
6. WHEN the Publisher uploads a photo, THE Publisher SHALL send it through the Image_Endpoint with the Owner_Token, with the `Content-Type` of the Photo_Blob.
7. WHEN the Publisher updates a published Storefront, THE Publisher SHALL upload the photos that are new or changed since the last successful publish and skip photos already uploaded under the same Image_Id.
8. WHEN the Publisher updates a published Storefront, THE Publisher SHALL send the Storefront update after the uploads and then delete from the Storefront_API every uploaded photo that no Product references.
9. IF a photo upload fails, THEN THE Publisher SHALL keep the shop published, tell the owner how many photos were not sent, offer "Try again", and leave the Customer_Page to show the emoji for those Products.
10. IF the Storefront_API rejects a photo with an unauthorized response, THEN THE Publisher SHALL stop uploading and show the existing message that the storefront needs to be published again.
11. IF a Product references an Image_Id that has no Image_Row, THEN THE Publisher SHALL skip that photo and publish the Product without it.
12. THE Publisher SHALL keep the Image_Ids of uploaded photos in the publication record in IndexedDB, and not in the Stack.
13. THE Publisher SHALL upload photos one at a time or with a concurrency of at most three.
14. FOR ALL Storefronts, the set of photos uploaded by one publish SHALL equal the set of Image_Rows referenced by the Storefront's Products, minus photos already uploaded under the same Image_Id (upload-set property).

### Requirement 12: Photo upload and delete endpoints with checks and rate limits

**User Story:** As a project owner, I want photo uploads to be authenticated, validated and limited, so that nobody can use the storefront as a file host.

#### Acceptance Criteria

1. THE Storefront_API SHALL provide `PUT /storefronts/:slug/images/:imageId` to store one photo and `DELETE /storefronts/:slug/images/:imageId` to remove one photo.
2. THE Storefront_API SHALL require a valid Owner_Token on `PUT` and `DELETE` of an Image_Endpoint, and SHALL compare it with the stored Token_Hash in constant time.
3. IF an Image_Endpoint write has a missing or wrong Owner_Token, THEN THE Storefront_API SHALL respond unauthorized without revealing whether the storefront exists.
4. FOR ALL tokens other than the issued Owner_Token, THE Image_Endpoint writes SHALL reject the request (wrong-token property).
5. THE Storefront_API SHALL validate the `slug` path parameter with the Slug schema and the `imageId` path parameter with the Image_Id schema before use.
6. IF a `PUT` request has a `Content-Type` other than `image/webp` or `image/jpeg`, THEN THE Storefront_API SHALL respond with an unsupported-media-type error and store nothing.
7. IF the first bytes of a `PUT` body do not match the Magic_Bytes of the declared `Content-Type`, THEN THE Storefront_API SHALL respond with a validation error and store nothing.
8. IF a `PUT` body is empty or larger than 40,960 bytes, THEN THE Storefront_API SHALL respond with a payload-too-large or validation error and store nothing.
9. THE Storefront_API SHALL check the body size on the raw bytes before it reads the body further.
10. IF a `PUT` body is a PNG, GIF, SVG, HTML or any other type than WebP or JPEG, THEN THE Storefront_API SHALL reject the request and store nothing.
11. IF a shop already holds 50 photos and a `PUT` would add a 51st Image_Id, THEN THE Storefront_API SHALL respond with a limit error and store nothing.
12. WHEN the Storefront_API stores a photo, THE Storefront_API SHALL write one Image_Item in the Order_Store holding the bytes, the MIME type, the byte size and the creation time.
13. THE Storefront_API SHALL accept a repeated `PUT` of the same Image_Id by the same owner and replace the Image_Item.
14. THE Image_Rate_Limiter SHALL limit Image_Endpoint writes per client IP and per shop within a time window, and SHALL respond with a rate-limit error when a limit is exceeded.
15. THE Storefront_API SHALL respond to a `DELETE` of an Image_Id that does not exist with success, so that retries are safe.
16. THE Storefront_API SHALL write logs for Image_Endpoints that hold only the route template, status code, error code and counts, and no slug, Image_Id, token, hash or IP.
17. THE Storefront_API SHALL validate every Image_Endpoint response body with Zod before it is sent, except the binary body of the public read.
18. THE Memory_Adapter and THE Dynamo_Adapter SHALL both implement the image operations of the `OrderStoreAdapter` contract and pass the same contract tests.
19. FOR ALL byte strings that do not start with the Magic_Bytes of the declared type, THE Storefront_API SHALL store no Image_Item (magic-byte property).

### Requirement 13: Public photo read, caching and delete on unpublish

**User Story:** As a customer, I want product photos to load fast and only while the shop is open, so that browsing is quick and the owner stays in control.

#### Acceptance Criteria

1. THE Storefront_API SHALL provide `GET /storefronts/:slug/images/:imageId` that needs no token and returns the stored bytes with the stored `Content-Type`.
2. THE Storefront_API SHALL send `Cache-Control: public, max-age=86400` and an `ETag` on a successful photo read.
3. WHEN a photo read carries an `If-None-Match` header equal to the stored `ETag`, THE Storefront_API SHALL respond `304 Not Modified` with no body.
4. THE Storefront_API SHALL send `X-Content-Type-Options: nosniff` and `Content-Disposition: inline` on a photo read.
5. IF the slug, the Image_Id or the Image_Item does not exist, THEN THE Storefront_API SHALL respond `404` with `Cache-Control: no-store`.
6. WHILE a Storefront is unpublished, THE Storefront_API SHALL respond `404` to every photo read of that Storefront.
7. WHEN the owner confirms unpublish, THE Storefront_API SHALL delete every Image_Item of the Storefront.
8. WHEN the Storefront_API deletes the Image_Items on unpublish, THE Storefront_API SHALL still stop serving the Storefront and report success when the Image_Items are already gone.
9. IF deleting the Image_Items fails during unpublish, THEN THE Storefront_API SHALL keep the Storefront closed, return an error that lets the Publisher retry, and serve no photo of that Storefront.
10. WHEN the owner republishes a previously unpublished Storefront, THE Publisher SHALL upload every Photo_In_Use again.
11. THE Customer_Page SHALL build each photo address from the configured Storefront_API URL, the slug and the Image_Id, and SHALL load photos lazily with explicit width and height so that the layout does not shift.
12. IF a photo fails to load, THEN THE Customer_Page SHALL show the Product's emoji or the neutral placeholder.
13. THE Storefront_API SHALL return the Image_Id of each Product in the public storefront response, and SHALL return no photo bytes in the storefront response.
14. THE Storefront_API SHALL keep the other API responses at `Cache-Control: no-store`.
15. FOR ALL uploaded photos, reading a photo after upload SHALL return bytes equal to the uploaded bytes and an equal `Content-Type` (upload round-trip property).

### Requirement 14: Content security policy, in-memory API and SAM template

**User Story:** As a developer and operator, I want the security policy, local development mode and deployment template to cover photos, so that photos work in production and in two browser tabs without weakening the rules.

#### Acceptance Criteria

1. THE Content_Security_Policy SHALL allow `img-src` of `'self'`, `data:`, `blob:` and the origin of the configured Storefront_API URL, and no other origin.
2. WHERE no Storefront_API URL is configured, THE Content_Security_Policy SHALL add no image origin.
3. THE Content_Security_Policy SHALL keep `script-src 'self'` and `font-src 'self'`, with no `unsafe-eval`, no outside script origin and no outside font origin.
4. THE Pocket_Stacks_App SHALL cover the `img-src` change with a test of `buildCsp`.
5. THE Local_Dev_API SHALL implement the Image_Endpoints with the same request and response contract, validation, token checks, type, size and Magic_Bytes checks, rate limits, caching headers and delete-on-unpublish rules as the Storefront_API.
6. WHERE local development mode is enabled, THE Local_Dev_API SHALL keep photos in `localStorage` as base64 so that the state survives a reload and is shared between browser tabs.
7. IF `localStorage` rejects a photo write because the quota is exceeded, THEN THE Local_Dev_API SHALL respond with a limit error and keep the previous state.
8. WHERE local development mode is enabled, THE Customer_Page SHALL show photos from the Local_Dev_API through `blob:` or `data:` addresses.
9. THE SAM_Template SHALL route the Image_Endpoints through the existing `/{proxy+}` route with no new Lambda.
10. THE SAM_Template SHALL add to the Lambda role only the DynamoDB actions that the image code uses, and SHALL keep the resource limited to the Order_Store table.
11. THE SAM_Template SHALL keep CORS limited to the app origin and keep `PUT`, `DELETE` and the `X-Owner-Token` header allowed.
12. THE Storefront_API SHALL read and write binary request and response bodies through the HTTP API payload's base64 flags.
13. THE Order_Store SHALL hold, in addition to the items of the live-storefront spec, only Image_Items of published Storefronts.
14. THE Storefront_API SHALL keep the Gemini key and model id handling unchanged.

### Requirement 15: Customers can only view and order

**User Story:** As a shop owner, I want the public page to offer customers nothing but browsing and ordering, so that nobody can change my shop or photos from it.

#### Acceptance Criteria

1. THE Customer_Page and THE Tracking_Page SHALL show no control that edits a Storefront, a Product, a photo or a Theme.
2. THE Customer_Page SHALL show no Publish, Unpublish, SHOP, Edit, Take photo, Choose photo or Theme_Picker control.
3. THE Customer_Page SHALL make only `GET` requests for the storefront, photos and order status, and `POST` for order creation.
4. THE Customer_Page SHALL ignore every query parameter other than `s` and `o`, and a query parameter SHALL NOT change the Theme.
5. THE Customer_Bundle SHALL contain no import from `src/ui/`, `src/data/`, `src/ai/`, the Photo_Pipeline, the Theme_Picker or the Publisher.
6. THE Customer_Page SHALL read no Owner_Token and SHALL read no row of the `publications`, `stacks` or Image_Store tables.
7. THE Pocket_Stacks_App SHALL cover requirements 15.1 to 15.6 with a source scan test and a render test of the Customer_Page.
8. WHEN a customer opens the Public_Link on the same device as the owner, THE Customer_Page SHALL still show no owner control.
9. THE Customer_Page SHALL render Storefront and Order text as plain text and never as HTML.

### Requirement 16: Owner toolbar as a bottom bar with a More menu

**User Story:** As a shop owner on a small phone, I want the main actions in one tidy bar at the bottom and the rest in a menu, so that I can reach them with my thumb and the screen is not cluttered.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL show the Owner_Toolbar of a Stack screen as the Bottom_Bar, fixed to the bottom of the viewport, in a single row.
2. THE Bottom_Bar SHALL hold at most five buttons: Home, Edit, Shop, Orders (when the Stack has a Storefront), and More.
3. THE More_Menu SHALL hold History, Share, Order form, Import and Publish (when the Stack has a Storefront).
4. THE Bottom_Bar SHALL give every button a tap target of at least 44 pixels in height and width and a text label.
5. THE Bottom_Bar SHALL fit a viewport width of 320 pixels without wrapping and without horizontal scrolling.
6. THE Bottom_Bar SHALL respect the device's bottom safe area.
7. WHEN the owner taps More, THE Pocket_Stacks_App SHALL open the More_Menu above the Bottom_Bar and set `aria-expanded` on the More button.
8. WHEN the owner taps outside the More_Menu, presses Escape, or chooses an item, THE Pocket_Stacks_App SHALL close the More_Menu and return focus to the More button.
9. THE More_Menu SHALL give every item a tap target of at least 44 pixels in height and be usable with the keyboard.
10. WHILE one or more Orders have the status new, THE Bottom_Bar SHALL show the count on the Orders button.
11. WHILE the Orders button is not on the Bottom_Bar and one or more Orders have the status new, THE Bottom_Bar SHALL show a dot on the More button.
12. WHILE the Edit mode is on, THE Bottom_Bar SHALL show the Edit button as selected.
13. THE Pocket_Stacks_App SHALL place the Chat_Drawer above the Bottom_Bar so that neither covers the other, and SHALL leave enough space at the end of the content for both.
14. WHILE a sheet is open, THE Pocket_Stacks_App SHALL hide the Chat_Drawer and keep the Bottom_Bar from covering the sheet's buttons.
15. THE Bottom_Bar and THE More_Menu SHALL use the Classic_Style.
16. WHERE the visitor has set `prefers-reduced-motion: reduce`, THE More_Menu SHALL open without animation.
17. THE Home_Screen action row SHALL keep every button at a tap target of at least 44 pixels and fit a viewport width of 320 pixels without horizontal scrolling.

### Requirement 17: Original assets and open-licensed fonts

**User Story:** As a project owner, I want every asset to be original or openly licensed and recorded, so that the project is safe to publish.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL use only art, icons and illustrations that are drawn for this project, and record each in the Credits_File with the licence `MIT`.
2. THE Pocket_Stacks_App SHALL use only fonts under the SIL Open Font License 1.1 or an equivalent open licence, and record each font, its source and its licence in the Credits_File.
3. THE Pocket_Stacks_App SHALL ship every font as a file inside the app build, through a package such as `@fontsource/*`, with the Latin subset only.
4. THE Pocket_Stacks_App SHALL load no image, font, stylesheet or script from another origin, and SHALL contain no hot-linked asset address.
5. THE Pocket_Stacks_App SHALL store the Gallery icons and landing illustrations as SVG files or inline SVG drawn for this project, or as emoji.
6. THE Pocket_Stacks_App SHALL include no stock photo.
7. THE Starter_Stacks SHALL contain only original text and emoji.
8. THE Pocket_Stacks_App SHALL cover requirements 17.4 and 17.6 with a source scan test that finds no `http://` or `https://` address in any `src=`, `href=` for a stylesheet, `url(` or `@import` of the built CSS, HTML and source files, apart from the allowed `wa.me` link and the configured API URLs.
9. THE Pocket_Stacks_App SHALL cover requirement 17.2 with a test that fails when a font family used in the Theme_Registry has no entry in the Credits_File.
10. THE Credits_File SHALL list each Theme font under its own row.

### Requirement 18: Steering documents and naming

**User Story:** As a maintainer, I want the steering documents to describe the new split between the builder's look and the storefront themes, so that future work follows the right rules.

#### Acceptance Criteria

1. THE Pocket_Stacks_App project SHALL update `.kiro/steering/retro-style.md` so that its scope is the Classic Theme and the builder's own identity (app shell, Landing_Page, SHOP_Editor, sheets, Bottom_Bar and More_Menu), and so that it states that storefront Themes other than Classic are not bound by the retro palette.
2. THE Pocket_Stacks_App project SHALL update the `fileMatchPattern` of `retro-style.md` to include the Landing_Page, Bottom_Bar and More_Menu source files and the Classic Theme definition.
3. THE Pocket_Stacks_App project SHALL add `.kiro/steering/storefront-themes.md` that defines the five Themes, the CSS_Variables contract, the Theme_Layout and Header_Style rules, the WCAG AA and 44-pixel rules, the reduced-motion rule, the Legacy_Theme_Id mapping and the Fallback_Theme.
4. THE Pocket_Stacks_App project SHALL update `.kiro/steering/product.md` so that its must-ship list includes the landing page, storefront themes and product photos, and so that its cloud exception names published product photos as stored data that is deleted on unpublish.
5. THE Pocket_Stacks_App project SHALL update `.kiro/steering/security.md` with the photo rules: type, size and Magic_Bytes checks, owner-token endpoints, rate limits, delete on unpublish, metadata stripped on the device, and a public page with no editing controls.
6. THE Pocket_Stacks_App project SHALL update `.kiro/steering/tech.md` with the `images` table in IndexedDB, the Photo_Pipeline, self-hosted fonts, the new folder entries and the `img-src` Content_Security_Policy rule.
7. THE Pocket_Stacks_App project SHALL update `.kiro/steering/stack-schema.md` with the Product `imageId` field, the five Canonical_Theme_Ids, the Legacy_Theme_Id mapping and the new `schemaVersion`.
8. THE Pocket_Stacks_App project SHALL update `README.md` to list the landing page, the five themes and optional product photos.
9. THE Pocket_Stacks_App project SHALL remove the name of the 1987 product that inspired the card-and-stack idea from every file in the repository outside `node_modules`, `dist` and `.git`, including `.kiro/steering/product.md` and `.kiro/hooks/repo-rules-check.kiro.hook`, and SHALL NOT write that name in any new file.
10. WHEN the project removes the name from `.kiro/steering/product.md`, THE Pocket_Stacks_App project SHALL keep the rule that a trademarked name, Apple artwork, Chicago and Geneva fonts, icons and sounds are not used, worded without the name.
11. WHEN the project removes the name from `.kiro/hooks/repo-rules-check.kiro.hook`, THE hook SHALL keep its check that no source file contains the trademarked name, worded without writing the name.
12. THE Pocket_Stacks_App SHALL cover requirement 18.9 with a repository scan test that builds the name from parts so that the test file does not contain the name.
13. THE Pocket_Stacks_App project SHALL add `.kiro/specs/landing-themes-photos/` to version control and SHALL NOT add `.kiro/` to `.gitignore`.

## Correctness Properties for Property-Based Testing

These properties are mandatory. The design and task phases SHALL include a fast-check property test for each of them, and no property test is optional.

1. **Theme resolution is total**: FOR ALL strings, the Theme_Registry returns one of the five Themes, and every Legacy_Theme_Id maps as stated in Requirement 6.1 (Requirements 6.1 to 6.5).
2. **Theme contrast**: FOR ALL Themes and all required colour pairs, the Contrast_Ratio meets its WCAG AA limit (Requirement 5.1 to 5.3). This property runs over the finite Theme set, so it is an exhaustive test and not a random one.
3. **Theme content invariance**: FOR ALL valid Storefronts and all Themes, the rendered text, Products and controls are the same (Requirement 4.16).
4. **Migration**: FOR ALL valid Stacks of an older `schemaVersion`, migration produces a valid Stack that keeps all data except the mapped `themeId` (Requirement 6.10).
5. **AI theme sanitising**: FOR ALL AI `themeId` strings, the AI_Builder output holds a Canonical_Theme_Id, and Products keep their existing `imageId` (Requirements 8.4, 8.8, 8.10).
6. **Photo output invariant**: FOR ALL valid pictures, the Photo_Blob has a longest side of at most 600 pixels, at most 40,960 bytes, a MIME type of `image/webp` or `image/jpeg`, matching Magic_Bytes and no metadata (Requirement 9.17).
7. **Backup round trip**: FOR ALL valid sets of Image_Rows, backup then restore returns equal rows (Requirement 10.12).
8. **Upload set**: FOR ALL Storefronts, the photos uploaded equal the referenced Image_Rows minus those already uploaded (Requirement 11.14).
9. **Magic bytes**: FOR ALL byte strings and declared types, the Storefront_API stores an Image_Item only when type, size and Magic_Bytes all pass (Requirements 12.6 to 12.8, 12.19).
10. **Wrong token**: FOR ALL tokens other than the issued Owner_Token, every Image_Endpoint write rejects the request (Requirement 12.4).
11. **Upload round trip**: FOR ALL accepted photos, the public read returns the uploaded bytes and `Content-Type`, and returns `404` after unpublish (Requirements 13.6, 13.15).
12. **Gallery idempotence**: FOR ALL N taps on one Gallery business, exactly one copy exists (Requirement 3.10).
13. **Storefront schema round trip**: FOR ALL valid Storefronts including `imageId` and Canonical_Theme_Ids, serializing then parsing yields an equivalent Storefront (Requirements 6.6 and 10.3).
