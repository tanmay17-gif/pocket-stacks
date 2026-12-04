# Pocket Stacks

**Build your own small app by talking to your phone. Use it offline. Your data never leaves the device.**

Pocket Stacks revives the 1980s idea of personal apps made of *cards* grouped into *stacks*, for phones and for people who have never written code: tailors, shopkeepers, home bakers, teachers and students.

> Kiroween 2026 · Resurrection track

## The golden rule

**Online to build, offline to use.** The AI builds your app once. After that it runs offline on your phone: records, totals, saved questions, PDF bills and backups all work in airplane mode.

## Features (planned)

- Build an app by voice or chat. The AI writes a safe JSON description, never code.
- Tap to use, long-press to edit, on the same screen.
- Saved questions such as "Who owes me money?", answered offline.
- Undo, version history, and backup to a file.
- WhatsApp: share a whole app by link, send customers an order form, send PDF bills.

## Landing page, themes and photos

- **Landing page.** First-time visitors see a short introduction and a gallery of starter businesses, each with a one-line description and an emoji icon. Opening a starter creates a normal stack on the device. Returning users go straight to their apps.
- **Five themes** for the shop page customers see: Classic 1-bit, Modern Clean, Warm Café, Bold Street and Dark Pro. Each theme sets its own colours, fonts, layout and header style. Only the chosen theme's fonts are loaded. An unknown or old theme name falls back to Modern Clean.
- **Optional product photos.** A shop owner can add a picture to a product. The picture is resized and re-encoded on the device (WebP where supported, otherwise JPEG), which removes camera metadata such as location. Products without a photo look the same as before.

All art is drawn for this project and fonts are bundled, so nothing is hot-linked. See [CREDITS.md](CREDITS.md).

## Run locally

```bash
npm install
npm run dev
npm test
```
For AI chat in `npm run dev`, copy `infra/.env.example` to `infra/.env` and set `GEMINI_API_KEY` (free key from Google AI Studio) and `GEMINI_MODEL_ID`. Restart the dev server after editing it.

## Deploy (AWS)
Create an Amplify app first to get its address, then deploy the API with SAM:

```bash
cd infra && npm install && npm run build
sam deploy --guided -t template.yaml
```
Set `AppOrigin` to the Amplify address. Then build the site with the API address and upload `dist/` to Amplify:

```bash
VITE_STOREFRONT_API_URL=<ApiUrl> VITE_AI_API_URL=<ApiUrl>/ai npm run build
```

## Limits
Set in `src/storefront/server/service.ts`, `images.ts` and `infra/`. `AI_DAILY_CAP` and `MAX_LIVE_SHOPS` are SAM parameters in `infra/template.yaml`.

- **Live shops:** 2 per device, 500 in total (`MAX_LIVE_SHOPS`). Closing a shop frees its slot. Over a limit, publishing answers 409 `shop_limit`. Updates, orders and photos for existing shops are never blocked.
- **Publishing:** 10 per hour per IP.
- **Orders:** 20 per 10 minutes per IP, and 100 per 10 minutes per shop.
- **Photos:** 30 uploads per 10 minutes per IP and 60 per 10 minutes per shop; 51 photos per shop; 40 KB per photo.
- **AI:** 10 requests per minute per device, and `AI_DAILY_CAP` per day in total (default 300).
- **API throttling:** 10 requests per second, burst 20 (`ThrottlingRateLimit`, `ThrottlingBurstLimit`).

## How it's built with Kiro

Steering docs live in [`.kiro/steering`](.kiro/steering), specs in [`.kiro/specs`](.kiro/specs), and agent hooks in [`.kiro/hooks`](.kiro/hooks). A full write-up will be added before submission.

## License

[MIT](LICENSE). Third-party assets are listed in [CREDITS.md](CREDITS.md).
