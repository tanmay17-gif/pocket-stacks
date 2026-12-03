# Requirements Document

## Introduction

This feature adds five things to Pocket Stacks, building on the specs `landing-themes-photos`, `live-storefront`, `whatsapp-sharing` and `local-data`.

- **Modern landing page.** The first-visit page becomes a full-colour, responsive marketing page with a sticky header, a hero with a working Build_Box and an animated phone mockup, a theme showcase that uses the real storefront components, the Gallery, three steps, a "why" section, a short story about the 1980s card-and-stack idea, a privacy section and a footer. It replaces the Classic_Style landing page of `landing-themes-photos` Requirement 1 (acceptance criterion 1.13 no longer applies). The pixel font stays only in the logo and small accents.
- **Order alerts.** The owner is told about new orders from every app screen and for every published shop, through a badge, the page title count, a toast, and, after the owner turns them on, sound, vibration and system notifications. The app says plainly that alerts work only while the app is open. This extends the Orders_Poller of `live-storefront` Requirement 6 from one stack to all published shops.
- **Tell the shop on WhatsApp.** After a customer orders, the Customer_Page offers a `wa.me` link to the shop's published number with the order summary. The customer sends the message.
- **Make it mine and Rewind.** A shared app or a published shop can be copied as a private Copy_Stack that holds structure and products only. The `forkedFrom` field is kept and the app shows the family line. A Rewind slider moves through version history with exact restore.
- **Property tests** cover copies, Rewind and alerts.

What is already built and is reused, not rebuilt: the `forkedFrom` field in the Stack_Schema, the Share_Link decoder and the "Add to My Apps" import (`whatsapp-sharing` Requirement 5), `restoreToVersion` and the `stackVersions` table (`local-data` Requirement 5), the Orders_Poller and Orders_Inbox, the `since` poll cursor, the five Themes and the Customer_Page components, the Gallery and the Returning_Flag.

The golden rule is extended only as follows: the Orders_Poller may run for every published shop of the device, and the Customer_Page may show a WhatsApp link. No analytics, no accounts, no outside scripts, and the app never sends a message itself.

## Glossary

- **Pocket_Stacks_App**: The installable progressive web app used by the shop owner.
- **Stack**: The JSON description of an app, validated by the Stack_Schema.
- **Stack_Schema**: The Zod schema in `src/schema/` that validates Stacks, Storefronts, Products and patches.
- **Storefront**: The optional section of a Stack holding shop details, a Theme_Id and up to 50 Products.
- **Product**: An item in a Storefront.
- **Landing_Page**: The first-visit screen of the Pocket_Stacks_App.
- **Landing_Header**: The sticky header of the Landing_Page.
- **Hero**: The first section of the Landing_Page.
- **Build_Box**: The text input with a microphone button that sends the owner's words to the AI_Builder through the existing create flow.
- **Phone_Mockup**: The animated phone drawn in code (inline SVG or HTML and CSS) in the Hero.
- **Phone_Mockup_Story**: The ordered scenes of the Phone_Mockup: a typed sentence, the sentence turning into cards, a shop, an order arriving.
- **Theme_Showcase**: The Landing_Page section that shows one demo Storefront in any of the five Themes.
- **Theme**: One of the five storefront looks in the Theme_Registry.
- **Theme_Registry**: The static map in `src/storefront/theme/` from Theme_Id to Theme.
- **Customer_Page_Components**: The storefront components in `src/storefront/customerPage/` that render the public page.
- **Gallery**: The four Starter_Stacks shown on the Landing_Page: café, tailor, salon and grocery.
- **Starter_Stack**: A Stack shipped with the app as JSON in `src/stacks/`.
- **Returning_Flag**: A row in the `settings` table of IndexedDB that marks a device as used before.
- **Home_Screen**: The owner's screen listing their apps.
- **Pixel_Font**: The Silkscreen font used for the logo and small accents.
- **Story_Section**: The short Landing_Page section about 1980s personal card software.
- **Reduced_Motion**: The `prefers-reduced-motion: reduce` setting of the visitor.
- **Order**: A customer request placed on the Customer_Page.
- **Order_Id**: The unguessable random identifier of an Order.
- **Order_Status**: One of new, accepted, ready, delivered, cancelled.
- **Orders_Poller**: The part of the Pocket_Stacks_App that fetches new and changed Orders from the Storefront_API.
- **Orders_Inbox**: The screen listing Orders of one published Storefront.
- **Publication**: The IndexedDB record of a published Storefront, holding its slug and Owner_Token.
- **Published_Shop**: A Stack that has a Publication.
- **Owner_Token**: The random secret returned by publish and kept only in IndexedDB.
- **Storefront_API**: The backend HTTP API (one HTTP API Gateway, one Lambda on Node 22) that serves storefronts, orders and photos.
- **Poll_Cursor**: The `since` value that the Orders_Poller sends so that the Storefront_API returns only new or changed Orders.
- **Alert_Center**: The part of the Pocket_Stacks_App that watches all Orders_Poller results and raises Order_Alerts.
- **Order_Alert**: One notification event for one new Order, shown through the enabled alert channels.
- **Alert_Ledger**: The IndexedDB table of Order_Ids for which an Order_Alert has been raised.
- **Alert_Channel**: One of badge, title count, toast, sound, vibration, system notification.
- **Alert_Settings**: The owner's choices in the `settings` table: sound on or off, vibration on or off, system notifications on or off. All start off.
- **Alert_Badge**: The count of Orders with status new, summed over all Published_Shops, shown on every app screen.
- **Title_Count**: The `(n)` prefix of the document title, where n is the Alert_Badge.
- **Toast**: A short message that appears over the screen and disappears by itself.
- **System_Notification**: A notification shown by the browser Notification API.
- **Open_App_Notice**: The plain text that says alerts work only while the app is open.
- **Customer_Page**: The public web page opened from the Public_Link.
- **Tracking_Page**: The public page that shows the status of one Order.
- **Order_Confirmation**: The Customer_Page screen shown after an Order is placed.
- **WhatsApp_Handoff**: The "Tell the shop on WhatsApp" link on the Order_Confirmation.
- **Order_Summary_Text**: The prefilled message text of the WhatsApp_Handoff.
- **Shop_Number**: The value of `storefront.whatsapp` that the owner published.
- **Make_It_Mine**: The action that creates a Copy_Stack from a shared app or a Published_Shop.
- **Copy_Stack**: A new Stack created on the device by Make_It_Mine.
- **Share_Link**: A link or payload that carries a Stack's structure to another person.
- **Copy_Source**: A shared app (opened from a Share_Link) or a Published_Shop (opened from a Public_Link).
- **Copy_Permission**: The owner's per-Storefront choice, stored in the Storefront, that tells the Storefront_API whether the public storefront may be copied.
- **Copy_Payload**: The data that Make_It_Mine reads from the Copy_Source.
- **Private_Data**: Records, Orders, bills, Owner_Token, Token_Hash, slug, Publication data, Shop_Number, phone numbers, addresses, notes, customer names, Image_Ids, photos and version history.
- **Family_Line**: The text under a Copy_Stack's name that shows the chain of `forkedFrom` ancestors, for example "Copy of Asha's Café, version 3".
- **Rewind_Slider**: The control in the version history sheet that moves through the saved versions of one Stack.
- **Version_Snapshot**: The Stack as it stood after one saved version, rebuilt from `stackVersions` rows.
- **Rewind_Preview**: The read-only display of a Version_Snapshot while the owner drags the Rewind_Slider.
- **Exact_Restore**: Making the stored Stack deeply equal to a Version_Snapshot.
- **Classic_Style**: The 1-bit look defined in `retro-style.md`.
- **Contrast_Ratio**: The WCAG 2.x relative luminance contrast ratio between two colours.
- **Content_Security_Policy**: The CSP applied by `buildCsp` in `vite.config.ts`.
- **Credits_File**: `CREDITS.md`.
- **Steering_Docs**: The files in `.kiro/steering/`.
- **Local_Dev_API**: The in-memory implementation of the Storefront_API contract, with state in `localStorage`.

## Requirements

### Requirement 1: Landing page structure and sticky header

**User Story:** As a first-time visitor, I want a clear modern page that explains Pocket Stacks and lets me start at once, so that I understand it in a few seconds.

#### Acceptance Criteria

1. WHILE the Returning_Flag is absent, THE Pocket_Stacks_App SHALL show the Landing_Page instead of the Home_Screen.
2. THE Landing_Page SHALL contain, in this order: the Landing_Header, the Hero, the Theme_Showcase, the Gallery, the how-it-works section, the why section, the Story_Section, the privacy section and the footer.
3. THE Landing_Header SHALL stay fixed at the top of the viewport while the visitor scrolls.
4. THE Landing_Header SHALL show the logo and the links "How it works", "Examples" and "Open my apps".
5. WHEN the visitor taps "How it works" or "Examples", THE Landing_Page SHALL scroll to the matching section and move focus to that section's heading.
6. WHEN the visitor taps "Open my apps", THE Pocket_Stacks_App SHALL set the Returning_Flag and show the Home_Screen.
7. WHILE the viewport is narrower than 600 pixels, THE Landing_Header SHALL show the logo and the three links without horizontal scrolling and without covering the Hero's headline.
8. THE Landing_Page SHALL show the headline "Say what your business does. Get your app and shop." as the page's only `h1` element.
9. THE Landing_Page SHALL give each section an `h2` heading and a landmark, so that a screen reader can jump between sections.
10. THE Landing_Page SHALL show the footer with a link to the project's GitHub page, the licence name and a link to the Credits_File.
11. WHEN the Landing_Page loads, THE Landing_Page SHALL make no network request.
12. THE Landing_Page SHALL read the GitHub address from one named constant, and SHALL open it in a new tab with `rel="noopener noreferrer"`.

### Requirement 2: Full-colour visual design

**User Story:** As a visitor, I want a modern, colourful page that still feels friendly and hand-made, so that I trust it.

#### Acceptance Criteria

1. THE Landing_Page SHALL use a full-colour palette defined as CSS custom properties in one stylesheet and SHALL NOT use the 1-bit black-and-white Classic_Style for its sections.
2. THE Landing_Page SHALL use the Pixel_Font only in the logo and in small accents of at most 24 pixels in size.
3. THE Landing_Page SHALL use a self-hosted open-licensed font for headings and body text other than the Pixel_Font.
4. THE Landing_Page SHALL lay out without horizontal scrolling at every viewport width from 320 pixels to 1920 pixels.
5. WHILE the viewport is 900 pixels wide or wider, THE Landing_Page SHALL place the Hero text and the Phone_Mockup side by side.
6. WHILE the viewport is narrower than 900 pixels, THE Landing_Page SHALL stack the Hero text above the Phone_Mockup.
7. THE Landing_Page SHALL use only art, icons and illustrations that are drawn for this project (inline SVG, CSS or emoji), and SHALL include no stock photo, no invented customer review, no invented testimonial and no invented statistic.
8. THE Landing_Page SHALL make no claim of a user count, rating, price saving or speed figure.
9. THE Pocket_Stacks_App SHALL keep the app shell, the Home_Screen, the SHOP_Editor, the sheets and the Bottom_Bar in the Classic_Style.

### Requirement 3: Hero with Build_Box

**User Story:** As a first-time visitor, I want to describe my business right in the Hero, so that I get my app without learning anything first.

#### Acceptance Criteria

1. THE Hero SHALL show the Build_Box with a visible label, a placeholder that gives one example sentence, a send button and a microphone button.
2. WHERE the browser provides speech recognition, THE Hero SHALL enable the microphone button to fill the Build_Box with the spoken words.
3. IF the browser provides no speech recognition, THEN THE Hero SHALL hide the microphone button and leave typing available.
4. THE Hero SHALL show at least four example chips, each with plain-English text of at most 120 characters.
5. WHEN the visitor taps an example chip, THE Hero SHALL put the chip text in the Build_Box, move focus to the Build_Box and send nothing to the AI_Builder.
6. WHEN the visitor sends the Build_Box content, THE Hero SHALL pass the words to the AI_Builder through the existing create flow and set the Returning_Flag when the Stack is created.
7. IF the Build_Box content is empty, THEN THE Hero SHALL keep the send button disabled.
8. WHILE the device is offline, THE Hero SHALL show the existing offline message "Offline: using works, AI editing paused." in place of an AI error and keep the Gallery usable.
9. IF the AI_Builder fails, THEN THE Hero SHALL show a short plain message with a retry button and keep the typed words.

### Requirement 4: Phone mockup animation

**User Story:** As a visitor, I want to see in a few seconds what the product does, so that I do not have to read.

#### Acceptance Criteria

1. THE Phone_Mockup SHALL be drawn in code with no image file, no video and no outside script.
2. THE Phone_Mockup SHALL play the Phone_Mockup_Story in this order: a sentence is typed, the sentence turns into cards, the cards become a shop, an order arrives with a badge.
3. THE Phone_Mockup SHALL use only original text and emoji, and SHALL show no real person's name, no real phone number and no real business name.
4. THE Phone_Mockup SHALL loop the Phone_Mockup_Story with a pause of at least 2 seconds between loops.
5. WHILE the Landing_Page tab is hidden, THE Phone_Mockup SHALL pause its animation.
6. WHILE the Phone_Mockup is outside the viewport, THE Phone_Mockup SHALL pause its animation.
7. WHERE Reduced_Motion is set, THE Phone_Mockup SHALL show one static scene that holds the typed sentence, the cards, the shop and the order badge together, and SHALL run no animation.
8. THE Phone_Mockup SHALL have `role="img"` with an `aria-label` that describes the four scenes in one sentence, and its animated children SHALL be hidden from assistive technology.
9. THE Phone_Mockup SHALL animate only `transform` and `opacity`.

### Requirement 5: Theme showcase using real storefront components

**User Story:** As a visitor, I want to try the five shop looks on a sample shop, so that I can see what my customers would see.

#### Acceptance Criteria

1. THE Theme_Showcase SHALL show one demo Storefront rendered by the Customer_Page_Components, and SHALL NOT use a separate copy of the markup or styles.
2. THE Theme_Showcase SHALL offer one control for each of the five Themes, labelled with the display names "Classic 1-bit", "Modern Clean", "Warm Café", "Bold Street" and "Dark Pro".
3. THE Theme_Showcase SHALL behave as a single-choice group that works with touch, mouse and keyboard, with a visible selected state.
4. WHEN the visitor selects a Theme, THE Theme_Showcase SHALL redraw the demo Storefront in that Theme within 200 milliseconds and without a network request.
5. THE Theme_Showcase SHALL start with the `modern` Theme selected.
6. THE Theme_Showcase SHALL apply the Theme's CSS_Variables to the demo container only, so that the rest of the Landing_Page keeps its own palette.
7. THE Theme_Showcase SHALL take the demo Storefront from a Starter_Stack's Storefront and SHALL use no photo and no Image_Id.
8. THE Theme_Showcase SHALL render the demo Storefront as view-only, with no add-to-cart, order or edit control that sends data.
9. THE Theme_Showcase SHALL load fonts only from files shipped in the app, and SHALL load the font files of a Theme only when that Theme is first selected.
10. THE Theme_Showcase SHALL fit a viewport width of 320 pixels without horizontal scrolling.
11. FOR ALL five Themes, THE Theme_Showcase SHALL render the same demo text, Products and prices (content invariance property).

### Requirement 6: Gallery, how it works, why, story and privacy sections

**User Story:** As a visitor, I want ready-made examples, a short explanation, an honest reason to try it and a clear privacy promise, so that I can decide.

#### Acceptance Criteria

1. THE Gallery SHALL reuse the four Starter_Stacks and the one-tap install of `landing-themes-photos` Requirement 3 and SHALL create no second copy of a business that is already installed.
2. WHEN the visitor taps a Gallery business, THE Pocket_Stacks_App SHALL install or open that Starter_Stack with one tap, make no network request and set the Returning_Flag.
3. THE how-it-works section SHALL show exactly three numbered steps: say what you do, get your app and your shop, share the link on WhatsApp.
4. THE why section SHALL state these three problems in plain words: orders get lost in chats, money owed to the owner is forgotten, and business software costs too much.
5. THE why section SHALL present each problem with the matching Pocket_Stacks_App answer: orders arrive in one inbox, a saved question lists who owes money, and the app is free to use with no account.
6. THE Story_Section SHALL describe in at most 80 words that personal computers of the 1980s had a card-and-stack program that let ordinary people build small apps, and that Pocket Stacks brings the idea to phones.
7. THE Story_Section SHALL refer to that program only in generic words and SHALL NOT contain the program's name, its maker's name or any related trademarked name.
8. THE privacy section SHALL state in at most 40 words that records stay on the phone, that only a shop the owner publishes goes online, and that no account is needed.
9. THE privacy section SHALL state that order alerts need the app to be open.
10. THE Pocket_Stacks_App SHALL cover requirements 2.7, 2.8, 6.7 and 4.3 with a source scan test.

### Requirement 7: Returning visitors and routing

**User Story:** As a returning user, I want to go straight to my apps, so that I do not scroll past an introduction.

#### Acceptance Criteria

1. WHEN the Pocket_Stacks_App opens and the Returning_Flag is present, THE Pocket_Stacks_App SHALL show the Home_Screen first and render no part of the Landing_Page.
2. WHEN the Pocket_Stacks_App opens on a device that has any Stack other than an unchanged Starter_Stack, any record, any bill or any Publication and has no Returning_Flag, THE Pocket_Stacks_App SHALL set the Returning_Flag before the first screen is drawn.
3. WHERE a Share_Link, an order-form link or a Public_Link is open, THE Pocket_Stacks_App SHALL show that link's screen before the Landing_Page.
4. THE Pocket_Stacks_App SHALL keep the Returning_Flag on the device and send it nowhere.
5. THE Pocket_Stacks_App SHALL keep the existing Home_Screen chat box so that a returning user can build a new app.

### Requirement 8: Landing page motion, accessibility and offline use

**User Story:** As a visitor with low vision, a motion sensitivity, a large thumb or a weak connection, I want the page to be calm, readable and usable, so that I can start without trouble.

#### Acceptance Criteria

1. THE Landing_Page SHALL limit animation to `transform` and `opacity` effects of at most 600 milliseconds each, apart from the Phone_Mockup loop.
2. WHERE Reduced_Motion is set, THE Landing_Page SHALL set every animation and transition duration to zero, show no moving element and scroll by jumping instead of smooth scrolling.
3. THE Landing_Page SHALL give body text, muted text, link text, button text and text on every coloured background a Contrast_Ratio of at least 4.5 to 1, and large text a Contrast_Ratio of at least 3 to 1.
4. THE Landing_Page SHALL give input borders, focus outlines and icon-only controls a Contrast_Ratio of at least 3 to 1 against the adjacent colour.
5. THE Pocket_Stacks_App SHALL compute the Contrast_Ratio of every colour pair of the Landing_Page palette in an automated test that fails when a ratio is below its limit.
6. THE Landing_Page SHALL give every button, link, chip, Theme control and Gallery card a tap target of at least 44 pixels in height and width.
7. THE Landing_Page SHALL use body text of at least 16 pixels.
8. THE Landing_Page SHALL show a visible focus outline on every focusable element and keep a logical tab order that follows the visual order.
9. THE Landing_Page SHALL provide a "Skip to the Build_Box" link as the first focusable element.
10. THE Landing_Page SHALL convey information with text in addition to colour.
11. WHILE the device is offline, THE Landing_Page SHALL render completely from the cached app shell, with the Build_Box, the Gallery, the Theme_Showcase and the "Open my apps" link usable.
12. THE Landing_Page SHALL load no script, stylesheet, font or image from another origin, and the Content_Security_Policy SHALL stay unchanged by this feature for scripts, fonts and styles.
13. THE Landing_Page SHALL be lazy-loaded as its own chunk, so that a returning user does not download it.

### Requirement 9: Order alerts from every screen

**User Story:** As a shop owner, I want to be told about a new order wherever I am in the app, so that I do not miss a customer.

#### Acceptance Criteria

1. WHILE the Pocket_Stacks_App is open and at least one Published_Shop exists, THE Alert_Center SHALL watch the Orders of every Published_Shop, on every screen including the Home_Screen, a Stack screen, a sheet and the Landing_Page.
2. THE Alert_Badge SHALL show the number of Orders with status new, summed over all Published_Shops, on every screen except the Landing_Page.
3. WHILE the Alert_Badge is greater than zero, THE Pocket_Stacks_App SHALL set the document title to `(n) Pocket Stacks`, where n is the Alert_Badge.
4. WHEN the Alert_Badge becomes zero, THE Pocket_Stacks_App SHALL restore the title to `Pocket Stacks`.
5. WHEN an Order that has no entry in the Alert_Ledger arrives with status new, THE Alert_Center SHALL raise one Order_Alert.
6. WHEN an Order_Alert is raised and the app is visible, THE Alert_Center SHALL show a Toast with the shop name, the customer name, the item count and the total, and the Toast SHALL offer a button that opens that shop's Orders_Inbox.
7. THE Toast SHALL disappear after 8 seconds, SHALL be announced to assistive technology with `role="status"`, and SHALL stay on screen while it has keyboard focus.
8. THE Alert_Center SHALL stack at most three Toasts at one time and merge further new Orders into one Toast that shows the count.
9. WHEN an Order_Alert is raised, THE Alert_Center SHALL write the Order_Id to the Alert_Ledger before it shows any Alert_Channel.
10. IF an Order arrives again in a later poll, in another poll of the same shop, or after a reload, THEN THE Alert_Center SHALL raise no second Order_Alert for it.
11. THE Alert_Center SHALL raise no Order_Alert for Orders that were already present the first time a shop is watched on this device, and SHALL count them only in the Alert_Badge.
12. WHEN a Publication is removed by unpublish, THE Alert_Center SHALL stop watching that shop and remove its Orders from the Alert_Badge.
13. WHEN the owner opens a shop's Orders_Inbox, THE Pocket_Stacks_App SHALL keep one Orders_Poller per shop and one alert per Order.
14. THE Alert_Center SHALL show no customer name, phone, address or note in any log, and SHALL write logs that hold only counts and error codes.
15. FOR ALL sequences of polls that deliver one Order any number of times and in any order, THE Alert_Center SHALL raise exactly one Order_Alert for that Order (exactly-once property).

### Requirement 10: Alert settings, sound, vibration and system notifications

**User Story:** As a shop owner, I want to choose how I am alerted, so that the app is useful without being noisy.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL provide an "Order alerts" panel, reachable from the More_Menu and from the Home_Screen, that shows the Alert_Settings.
2. THE Alert_Settings SHALL start with sound, vibration and system notifications turned off.
3. THE "Order alerts" panel SHALL show the Open_App_Notice in plain words: "Alerts work only while Pocket Stacks is open on your phone. Close the app and you will not hear about new orders."
4. THE Pocket_Stacks_App SHALL show the Open_App_Notice again in the Toast that confirms the owner turned an alert channel on.
5. WHEN the owner turns sound on, THE Pocket_Stacks_App SHALL play the order sound once as a preview, which also unlocks audio playback in the browser.
6. WHERE sound is on, THE Alert_Center SHALL play one original, open-licensed sound for each Order_Alert, and SHALL play no more than one sound per 2 seconds.
7. WHERE the browser provides vibration and vibration is on, THE Alert_Center SHALL vibrate once, for at most 400 milliseconds, for each Order_Alert.
8. IF the browser provides no vibration, THEN THE "Order alerts" panel SHALL hide the vibration option.
9. WHEN the owner turns system notifications on, THE Pocket_Stacks_App SHALL ask the browser for notification permission, and SHALL ask only in response to that tap.
10. IF notification permission is denied or the browser provides no Notification API, THEN THE "Order alerts" panel SHALL keep the switch off, explain in one sentence how to allow notifications in the browser settings, and keep the other Alert_Channels working.
11. WHERE system notifications are on and permission is granted, WHEN an Order_Alert is raised while the app is open but hidden, THE Alert_Center SHALL show one System_Notification with the shop name and the item count, with no customer name, phone, address or note.
12. WHEN the owner taps a System_Notification, THE Pocket_Stacks_App SHALL focus the app window and open that shop's Orders_Inbox.
13. WHILE the app is visible, THE Alert_Center SHALL show no System_Notification for an Order_Alert.
14. THE Alert_Center SHALL use the Order_Id as the System_Notification `tag`, so that the browser shows at most one notification per Order.
15. WHEN permission is revoked in the browser settings, THE Pocket_Stacks_App SHALL show the system-notification switch as off the next time the panel opens.
16. THE Pocket_Stacks_App SHALL register no push subscription and send no data to any push service, and SHALL NOT claim that alerts work when the app is closed.
17. THE Pocket_Stacks_App SHALL keep the Alert_Settings on the device only.
18. THE "Order alerts" panel SHALL give every switch a tap target of at least 44 pixels and a text label.

### Requirement 11: Low-cost polling of all shops

**User Story:** As a project owner, I want alerts for many shops to cost little, so that the free tier lasts.

#### Acceptance Criteria

1. THE Orders_Poller SHALL send one request per Published_Shop per cycle and no request for a stack without a Publication.
2. THE Orders_Poller SHALL send the Poll_Cursor of the shop with every request.
3. WHEN a poll has a Poll_Cursor and the shop has no new or changed Order, THE Storefront_API SHALL answer with an empty `orders` list, and SHALL read no Order item to build the answer.
4. WHILE the Pocket_Stacks_App is visible and online, THE Orders_Poller SHALL poll the shop whose Orders_Inbox is open every 5 seconds, and every other Published_Shop every 10 seconds WHEN the device has 3 or fewer Published_Shops and every 30 seconds WHEN the device has more than 3 Published_Shops.
5. WHILE the Pocket_Stacks_App is hidden, THE Orders_Poller SHALL double the interval after each poll that finds no change, up to 5 minutes, and return to the visible-state interval within 1 second of the app becoming visible.
6. WHILE the device is offline, THE Orders_Poller SHALL send no request and SHALL resume when the device is online.
7. IF a poll request fails, THEN THE Orders_Poller SHALL double the interval of that shop, up to 5 minutes, and keep the Orders already shown.
8. IF the Storefront_API rejects the Owner_Token of one shop, THEN THE Orders_Poller SHALL stop polling that shop only, and THE Pocket_Stacks_App SHALL show the existing message that the storefront needs to be published again.
9. THE Orders_Poller SHALL spread the first requests of different shops by at least 500 milliseconds, and SHALL have no more than two requests in flight at one time.
10. THE Orders_Poller SHALL add random jitter of up to 10 percent to every interval.
11. THE Orders_Poller SHALL run in one place in the page, so that two screens never poll the same shop at the same time.
12. WHERE more than one browser tab of the Pocket_Stacks_App is open, THE Orders_Poller SHALL poll from one tab at a time, chosen with the Web Locks API or a `localStorage` lease, and the other tabs SHALL read results from IndexedDB.
13. WHEN two tabs are open, THE Alert_Center SHALL raise one Order_Alert per Order across both tabs, using the Alert_Ledger as the single record.
14. THE Local_Dev_API SHALL return the same poll results and the same empty answer for an unchanged Poll_Cursor as the Storefront_API.
15. THE Pocket_Stacks_App SHALL make no other background network request than the Orders_Poller.

### Requirement 12: Tell the shop on WhatsApp

**User Story:** As a customer, I want to send my order to the shop on WhatsApp in one tap, so that the owner sees it even if they are not looking at the app.

#### Acceptance Criteria

1. WHEN an Order is placed and the Storefront has a Shop_Number, THE Order_Confirmation SHALL show a button "Tell the shop on WhatsApp".
2. THE WhatsApp_Handoff SHALL be a link of the form `https://wa.me/<digits>?text=<encoded text>`, where `<digits>` is the Shop_Number reduced to digits.
3. THE Order_Summary_Text SHALL hold the shop name, the customer name, one line for each ordered Product with its quantity and line total, the order total with currency, and a closing sentence that the order was placed on the shop's page.
4. THE Order_Summary_Text SHALL hold no Order_Id, no Client_Request_Id, no slug, no tracking link, no Owner_Token, no Token_Hash and no Image_Id.
5. THE Order_Summary_Text SHALL hold the customer's phone, address and note only when the customer typed them for this Order, and SHALL hold nothing the customer did not enter.
6. THE Order_Summary_Text SHALL be at most 1,000 characters, and WHEN the full text is longer, THE WhatsApp_Handoff SHALL shorten the product lines and end with the count of omitted lines.
7. THE WhatsApp_Handoff SHALL be opened by the customer's tap and SHALL NOT open automatically.
8. THE Customer_Page SHALL send no message itself, and the customer SHALL press Send in WhatsApp.
9. THE Customer_Page SHALL render the link with `rel="noopener noreferrer"` and SHALL percent-encode every part of the text.
10. IF the Storefront has no Shop_Number or the number has fewer than 5 digits, THEN THE Order_Confirmation SHALL hide the WhatsApp_Handoff and show only the tracking information that already exists.
11. THE Order_Confirmation SHALL state that the order is already placed and that the WhatsApp message is an extra way to reach the shop.
12. THE Order_Confirmation SHALL keep the existing tracking link and status display unchanged.
13. THE Customer_Page SHALL build the WhatsApp_Handoff from the Order response and the public Storefront, and SHALL make no additional network request for it.
14. THE WhatsApp_Handoff SHALL have a tap target of at least 44 pixels and SHALL keep its text and icon colours at a Contrast_Ratio of at least 4.5 to 1 in every Theme.
15. FOR ALL Orders and Storefronts, THE Order_Summary_Text SHALL contain none of the Order_Id, the slug, the Client_Request_Id and any Image_Id of the Order and Storefront (no-secret-ids property).
16. THE WhatsApp_Handoff builder SHALL be a pure function in the Customer_Bundle that imports nothing from `src/ui/`, `src/data/`, `src/ai/` or the Publisher.

### Requirement 13: Make it mine on shared apps and published shops

**User Story:** As a person who receives a shared app or finds a published shop I like, I want a private copy I can change freely, so that I can start from someone else's work without taking their data.

#### Acceptance Criteria

1. WHEN a Share_Link opens, THE Pocket_Stacks_App SHALL show a "Make it mine" button on the preview card, in line with the existing "Add to My Apps" import of `whatsapp-sharing` Requirement 5, and SHALL use one code path for both.
2. WHERE the Storefront of a Published_Shop has Copy_Permission set to allowed, THE Customer_Page SHALL show a "Make it mine" link that opens the Pocket_Stacks_App's copy screen.
3. THE Copy_Permission SHALL be off by default for every Published_Shop, including shops published before this feature.
4. THE Publisher's publish summary SHALL show a switch "Let others make a private copy of this shop", set to off, and the owner SHALL be able to change it before publishing and at every later update.
5. WHILE Copy_Permission is off, THE Storefront_API SHALL respond to a Make_It_Mine read with a "copy not allowed" error and SHALL include no Copy_Payload in any response.
6. WHEN the owner turns Copy_Permission off for a published Storefront, THE Pocket_Stacks_App SHALL tell the owner that the change takes effect after the next Publish update, and that copies already made stay with their makers.
7. WHEN the visitor taps "Make it mine" on a Copy_Source, THE Pocket_Stacks_App SHALL show what will be copied and what will not, and SHALL create the Copy_Stack only after the visitor confirms.
8. THE Copy_Payload SHALL hold only structure and, for a Storefront, the shop name, tagline, Theme_Id, currency and Products without Image_Ids.
9. THE Copy_Stack SHALL hold none of the Private_Data: no records, no Orders, no bills, no Owner_Token, no slug, no Publication, no Shop_Number, no phone number, no Image_Id and no photo.
10. THE Copy_Stack SHALL have `storefront.whatsapp` set to an empty string, so that the new owner must enter their own number before publishing.
11. THE Copy_Stack SHALL start with an empty `records` table, no `stackVersions` rows other than its own first version, and no Publication.
12. THE Copy_Stack SHALL set `forkedFrom` to the source Stack's name and version, and SHALL keep any `forkedFrom` chain that the source already carries, up to 10 levels.
13. THE Pocket_Stacks_App SHALL give the Copy_Stack a new name if a Stack of the same name exists, and SHALL create a separate copy on every confirmed Make_It_Mine.
14. THE Pocket_Stacks_App SHALL validate the Copy_Stack with the Stack_Schema before saving and, IF validation fails, THEN SHALL save nothing and show a short message.
15. WHEN Make_It_Mine finishes, THE Pocket_Stacks_App SHALL set the Returning_Flag, open the Copy_Stack and tell the visitor that it is a private copy.
16. THE Copy_Source SHALL never be changed by Make_It_Mine.
17. THE Pocket_Stacks_App SHALL send no request to the Storefront_API for a shared app copy, and SHALL make one `GET` request for a Published_Shop copy.
18. THE AI_Builder SHALL receive no Private_Data from a Copy_Stack, as for every other Stack.
19. FOR ALL Copy_Sources with any Private_Data, THE Copy_Stack SHALL contain none of that Private_Data, checked by a deep scan of the serialized Copy_Stack and of every IndexedDB table row written by Make_It_Mine (no-leak property).

### Requirement 14: Family line

**User Story:** As a person who makes copies, I want to see where an app came from, so that credit and history are clear.

#### Acceptance Criteria

1. WHILE a Stack has `forkedFrom`, THE Home_Screen and the Stack screen SHALL show the Family_Line under the Stack's name.
2. THE Family_Line SHALL show the direct source's name and version and, WHERE the chain holds more than one ancestor, SHALL show at most three ancestors followed by "and N more".
3. THE Stack_Schema SHALL accept an optional `forkedFrom.from` field that holds the next ancestor with the same shape, up to 10 levels, and SHALL keep `forkedFrom` valid for Stacks that hold the old shape.
4. THE Stack_Schema SHALL increase `schemaVersion` by one, and THE Migration SHALL convert Stacks of older versions with no change to other fields.
5. THE Family_Line SHALL render ancestor names as plain text and never as HTML.
6. THE Family_Line SHALL hold no slug, no Owner_Token, no link and no contact detail.
7. THE Pocket_Stacks_App SHALL keep `forkedFrom` in Backup_Files, Share_Links and Copy_Stacks.
8. THE Family_Line SHALL be hidden from the Customer_Page and the Tracking_Page.
9. FOR ALL valid Stacks with a `forkedFrom` chain, serializing then parsing the Stack SHALL yield an equal chain (round-trip property).

### Requirement 15: Rewind slider over version history

**User Story:** As an owner, I want to slide back through my app's past versions and return to any of them exactly, so that I can recover from a bad change with confidence.

#### Acceptance Criteria

1. THE version history sheet SHALL show the Rewind_Slider with one step for each saved version of the Stack plus one step for the current Stack, ordered from the oldest to the newest, with the current Stack at the right end.
2. THE Rewind_Slider SHALL be a native `input type="range"` or an element with `role="slider"`, with `aria-valuetext` that gives the step's time and patch summary, and SHALL work with touch, mouse and keyboard, including arrow, Home and End keys.
3. WHEN the owner moves the Rewind_Slider, THE Pocket_Stacks_App SHALL show the Rewind_Preview of that Version_Snapshot within 200 milliseconds, read-only, and SHALL change no stored data.
4. THE Pocket_Stacks_App SHALL build a Version_Snapshot by applying the inverse patches from the current Stack back to the chosen version, in order.
5. WHEN the owner taps "Restore this version", THE Pocket_Stacks_App SHALL make the stored Stack deeply equal to the Version_Snapshot (Exact_Restore) in one IndexedDB transaction.
6. WHEN a Rewind is restored, THE Pocket_Stacks_App SHALL keep every version that was newer than the chosen one, so that the owner can rewind forward to any of them.
7. WHEN a Rewind is restored, THE Pocket_Stacks_App SHALL add one version row that holds the restore patch and its inverse, so that Undo undoes the Rewind.
8. THE Rewind SHALL leave Local_Records, Orders, the Publication and the Image_Store unchanged.
9. IF the restore fails Stack_Schema validation or the transaction fails, THEN THE Pocket_Stacks_App SHALL leave the stored Stack and every version row unchanged and show a short message.
10. IF a Version_Snapshot references an Image_Id with no Image_Row, THEN THE Pocket_Stacks_App SHALL restore the Stack and show the Product's emoji, as in `landing-themes-photos` Requirement 10.14.
11. THE Pocket_Stacks_App SHALL keep an Image_Row for every Image_Id that any kept version references, as in `landing-themes-photos` Requirement 10.6.
12. WHEN the Stack has no saved version, THE Rewind_Slider SHALL be disabled and the sheet SHALL say that there is nothing to rewind.
13. WHERE Reduced_Motion is set, THE Rewind_Preview SHALL change without a transition.
14. THE Rewind_Slider SHALL have a tap target of at least 44 pixels in height and a visible focus outline, and SHALL fit a viewport width of 320 pixels.
15. FOR ALL Stacks and all version histories, rewinding to version i and then rewinding to the original newest step SHALL leave the stored Stack deeply equal to the Stack before the first Rewind (round-trip property).
16. FOR ALL versions i, THE stored Stack after Exact_Restore of version i SHALL be deeply equal to the Version_Snapshot of version i (exact restore property).

### Requirement 16: Property tests and required tests

**User Story:** As a maintainer, I want every risky rule covered by a test that must pass, so that private data never leaks and alerts and history stay correct.

#### Acceptance Criteria

1. THE Pocket_Stacks_App SHALL include a fast-check property test for each of the three properties below, and no test in this spec SHALL be optional.
2. THE copy-privacy property test SHALL generate Copy_Sources with random records, Orders, bills, Owner_Tokens, slugs, Shop_Numbers, phone numbers, customer names and Image_Ids, and SHALL assert that the serialized Copy_Stack and every row written by Make_It_Mine hold none of them (Requirement 13.19).
3. THE Rewind property test SHALL generate random Stacks and random patch sequences, and SHALL assert that Exact_Restore of any version equals its Version_Snapshot and that rewinding to any version and then to the newest step restores the original Stack exactly (Requirements 15.15 and 15.16).
4. THE alert property test SHALL generate random sequences of polls with repeated, reordered and overlapping Orders across several shops and two tabs, and SHALL assert that each Order raises exactly one Order_Alert (Requirements 9.15 and 11.13).
5. THE Pocket_Stacks_App SHALL include a property test that the Order_Summary_Text holds none of the Order_Id, slug, Client_Request_Id and Image_Id (Requirement 12.15).
6. THE Pocket_Stacks_App SHALL include a property test that the `forkedFrom` chain round-trips through the Stack_Schema, a Share_Link and a Backup_File (Requirement 14.9).
7. THE Pocket_Stacks_App SHALL include unit tests for the Landing_Page contrast pairs, the reduced-motion rules, the section order, the Alert_Settings defaults, the poll intervals and backoff, and the Copy_Permission default.
8. THE Pocket_Stacks_App SHALL include render tests that show the Customer_Page has no editing control and that the Theme_Showcase uses the Customer_Page_Components.
9. THE Pocket_Stacks_App SHALL include a source scan test that finds no outside `http://` or `https://` address in `src=`, `href=` for a stylesheet, `url(` or `@import`, apart from the allowed `wa.me` link, the GitHub link and the configured API URLs, and finds no name of the 1980s product, built from parts so the test file does not contain it.
10. THE Pocket_Stacks_App SHALL run all tests of this spec in the existing test command and keep the repository's lint and type checks passing.

### Requirement 17: Steering documents, credits and spec housekeeping

**User Story:** As a maintainer, I want the steering documents to describe the new conventions, so that future work follows them.

#### Acceptance Criteria

1. WHEN the spec work is done, THE project SHALL update `.kiro/steering/retro-style.md` so that the Landing_Page is no longer in its scope, and so that it states that the Landing_Page is full colour and uses the Pixel_Font only for the logo and small accents.
2. WHEN the spec work is done, THE project SHALL update `.kiro/steering/product.md` so that the must-ship list names the modern landing page, order alerts, the WhatsApp_Handoff, Make_It_Mine and the Rewind_Slider, and so that the golden rule allows the Orders_Poller for every Published_Shop and states that alerts need the app open.
3. WHEN the spec work is done, THE project SHALL update `.kiro/steering/security.md` with the alert rules (no customer data in notifications or logs, permission asked only on a tap, no push subscription), the WhatsApp_Handoff rules (no secret ids, the customer sends the message) and the Make_It_Mine rules (structure and products only, Copy_Permission off by default, never records, Orders, Owner_Token, slug or Shop_Number).
4. WHEN the spec work is done, THE project SHALL update `.kiro/steering/stack-schema.md` with the `forkedFrom` chain, the Copy_Permission field, the new `schemaVersion` and the Rewind rule that restores add a version and keep forward history.
5. WHEN the spec work is done, THE project SHALL update `.kiro/steering/tech.md` with the Alert_Ledger table, the new folder entries and the poll interval rules.
6. WHEN the spec work is done, THE project SHALL update `.kiro/steering/storefront-themes.md` so that it states that the Theme_Showcase and the WhatsApp_Handoff use the same Theme_Registry and Customer_Page_Components.
7. THE project SHALL record every new font, icon, illustration and sound in the Credits_File with its source and licence, using only open licences.
8. THE project SHALL NOT write the name of the 1987 product that inspired the card-and-stack idea in any file, and SHALL describe it only as "1980s personal card software".
9. THE project SHALL keep `.kiro/specs/landing-alerts-remix/` in version control and SHALL NOT add `.kiro/` to `.gitignore`.
10. THE tasks document of this spec SHALL contain at most 8 top-level tasks, and every test task in it SHALL be required and not marked optional.

## Correctness Properties for Property-Based Testing

These properties are mandatory. The design and task phases SHALL include a fast-check property test for each of them.

1. **Copies never contain private data**: FOR ALL Copy_Sources, the Copy_Stack and every row written by Make_It_Mine hold no Private_Data (Requirements 13.8 to 13.11, 13.19).
2. **Rewind round trip and exact restore**: FOR ALL Stacks and version histories, Exact_Restore of version i equals its Version_Snapshot, and rewinding to any version and back restores the original Stack exactly (Requirements 15.5, 15.15, 15.16).
3. **One order, one alert**: FOR ALL poll sequences with repeats, reordering, several shops and two tabs, one Order raises exactly one Order_Alert (Requirements 9.5, 9.10, 9.15, 11.13).
4. **No secret ids in the WhatsApp text**: FOR ALL Orders and Storefronts, the Order_Summary_Text holds no Order_Id, slug, Client_Request_Id or Image_Id (Requirement 12.15).
5. **Family chain round trip**: FOR ALL valid `forkedFrom` chains, serialize then parse yields an equal chain (Requirement 14.9).
6. **Theme showcase content invariance**: FOR ALL five Themes, the demo text and Products are the same (Requirement 5.11).
