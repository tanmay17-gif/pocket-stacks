---
inclusion: always
---

# Product: Pocket Stacks

Pocket Stacks lets anyone build, change and use their own small app by talking to their phone.
It revives the 1980s idea of personal apps made of "cards" grouped into "stacks" (Kiroween 2026, Resurrection track).

## Who it is for
- Small business owners (tailors, vegetable vendors, home bakers, shopkeepers, tuition teachers): ledgers, orders, stock, bills.
- Teachers: quizzes, attendance, marks sheets on cheap phones.
- Students: learn how apps work by building and inspecting one.
- Customers of those owners: they only receive links, order forms and bills.

## The golden rule: online to build, offline to use
- The AI is used only while building or editing a stack. Everything else works with no internet.
- Never add a network call to normal use: no sync, no login, no analytics, no telemetry.
- One exception: published storefronts, the photos of products on a published storefront, and customer orders may be stored in the cloud (DynamoDB). Photos are deleted from the cloud when the owner unpublishes. Everything else (stacks, records, bills, backups, version history, AI prompts) stays on the device. The AI never receives photos.
- Publishing is always an explicit owner action with a confirmation that lists what becomes public. The only background network call allowed is the orders poll for a stack that has a published storefront.
- Customers open a storefront link with no install and no login. No payments are handled in the app.
- WhatsApp delivery is handed to the phone's share menu or a `wa.me` link. The app never sends messages itself.
- Voice input is only for building. Typing must always work as a fallback.
- "Saved questions" are created by the AI once, then run locally forever.
- If an AI call fails, the last valid stack version stays in place.
- Show the badge "Offline: using works, AI editing paused." when offline.

## Must-ship features
1. Build by conversation (short AI interview, then a working app; the chat stays open as the editor).
2. Card engine rendering about 15 fixed components from a JSON stack.
3. Build mode and use mode on the same screen: tap uses, long-press edits.
4. Local data in IndexedDB. Undo and version history. Backup and restore to a file.
5. Saved questions such as "Who owes me money?".
6. WhatsApp: share a whole stack by link, customer order form with order-code import, PDF bills and reminders.
7. Two polished starter stacks: Tailor Tracker and Quiz Maker.
8. Live storefront: the owner taps Publish, gets a mini-website link and QR code to share on WhatsApp. Customers browse, add to cart and order. The owner sees the order in the app and the customer sees status changes on the same link.
9. Landing page: first-time visitors see a headline, a build box with a microphone, example chips, a gallery of four ready-made businesses (café, tailor, salon, grocery), three steps and a privacy note. Returning users see their apps first.
10. Storefront themes: five themes (Classic 1-bit, Modern Clean, Warm Café, Bold Street, Dark Pro) with a live preview in SHOP. The AI picks a theme and can change it by chat.
11. Product photos: one optional photo per product, resized and compressed on the device, stored in IndexedDB, uploaded only when the product is published. Emoji stays as the fallback.

## Naming and legal
- Never use the name of the 1987 product that inspired the card-and-stack idea in code, UI, assets, docs, hooks or store text. It is a trademark. Tests that scan for it build the name from parts.
- Use only open-licensed fonts, icons and sounds. Record each license in `CREDITS.md`.
- Do not copy Apple artwork, fonts (Chicago, Geneva), icons or sounds. Evoke the era, do not clone it.

## Language and tone
- UI text is plain, short and friendly. Write for someone who has never used a computer much.
- Money is shown in the user's currency with no decimals unless needed.
