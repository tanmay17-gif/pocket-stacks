---
inclusion: always
---

# Security and privacy rules

- The AI never writes code. It returns JSON that must pass the Zod schema.
- Never use `eval`, `new Function`, `innerHTML` with stack content, or `dangerouslySetInnerHTML`.
- Treat every outside input as untrusted: AI output, share links, order codes, imported files, backups. Validate, size-limit and strip unknown keys before use.
- The AI sees only the user's words and the stack structure, never the records. Photo to Stack is the only exception and asks for consent every time.
- No accounts. Each device has an anonymous random token used only for rate limiting.
- Prompt text is never stored or logged, anywhere.
- The AI route stores nothing. Only published storefronts and customer orders are stored in the cloud (DynamoDB). Everything else stays on the device.
- Never log customer data (names, phones, addresses, notes) or prompts. Log only counts and error codes.
- Publishing returns a random owner token kept only in IndexedDB. The server stores only its SHA-256 hash, and every owner endpoint compares tokens in constant time. The token goes into a backup only after an explicit warning.
- Order ids are unguessable random values. Orders expire from the cloud after 90 days (TTL).
- The server recalculates all prices and totals from published products. Per-IP and per-shop order limits and a daily cap on AI calls apply. CORS is restricted to the app origin.
- Publish shows the owner what becomes public and needs confirmation. A published storefront carries only shop details and products, never records.
- Share links carry only stack structure. Order-form links carry only the catalog and the owner's chosen contact number. Tell the owner their number will be visible before sharing.
- Never auto-send a message. The user always taps Send in WhatsApp.
- A Content Security Policy blocks outside scripts and inline script execution.
- Never commit secrets. The Gemini API key (`GEMINI_API_KEY`) lives only in the Lambda environment (a `NoEcho` SAM parameter) and in the git-ignored `infra/.env` for local dev. It is never in frontend code, logs, URLs or git. Send it in the `x-goog-api-key` header only.
- `infra/.env` is listed in `.gitignore`.
- Product photos: the device decodes, resizes (longest side at most 600 px), re-encodes (WebP or JPEG, at most 40,960 bytes) and strips all metadata (EXIF, XMP, IPTC, ICC, GPS, thumbnail) before storing. Files over 15 MB are rejected before decoding.
- Photos leave the device only for products on a storefront the owner publishes. Unpublish deletes them. Share links, order-form links, forks and AI requests never carry an image id or photo. Backups carry photos only as validated base64 rows.
- The photo endpoints (`PUT`, `DELETE` `/storefronts/:slug/images/:imageId`) need the owner token. The server checks the declared type, the size and the magic bytes (`FF D8 FF` for JPEG, `RIFF` plus `WEBP` at offset 8 for WebP). `GET` is public and read-only.
- Photo writes are rate limited per client IP and per shop. Restoring a backup validates each image row (size, magic bytes against MIME type) and rejects the file if one fails.
- The public customer page has no editing controls. It only views products and places orders.
- The theme id is untrusted data. It is only a key into the static theme registry and never goes into a CSS string, class name, selector or URL.
- Order alerts: notifications, toasts, the title and logs never carry a customer name, phone, address or note. A system notification holds only the shop name and the item count, and uses the order id as its `tag`. Ask for notification permission only in response to the owner's tap on its switch. Register no push subscription and send nothing to a push service.
- Alert settings and the alert ledger stay on the device.
- WhatsApp_Handoff: the link is `https://wa.me/<digits>?text=<encoded text>` to the published shop number. The text never holds an owner token, a tracking secret, an internal id or a slug. The customer taps Send. The app never sends the message.
- Make_It_Mine: a copy holds structure and products only. Copy_Permission is off by default, including for shops published before it existed, and the server returns no copy payload while it is off. A copy never carries records, orders, bills, the owner token, the slug, the publication, the shop number, phone numbers, image ids or photos. `storefront.whatsapp` is empty in a copy.
- Family line text is rendered as plain text and holds no slug, token, link or contact detail.
- Cover photo: `coverImageId` is a photo key. It is stripped from share links, order-form links, Make_It_Mine copies and AI requests (`IMAGE_KEYS` in `src/photos/stripPhotos.ts`). The AI never receives it.
- Photo limit: at most 51 distinct photos per shop (`MAX_IMAGES_PER_SHOP` in `src/storefront/server/images.ts`). A photo shared by the cover and a product counts once, and replacing an existing image id adds nothing. The server returns 409 `limit_reached` when a new photo would exceed it.
- Develop_Effect canvas and CORS rule: the canvas reads published photos, so the `img` element uses `crossOrigin="anonymous"`. If the image fails to load, reload it once without `crossOrigin`. If that also fails, or the canvas is tainted, show the plain photo. Add no new response header and no new route for this.
- Never add `.kiro/` or any of its sub-folders to `.gitignore`.
