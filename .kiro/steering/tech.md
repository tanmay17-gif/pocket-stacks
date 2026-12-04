---
inclusion: always
---

# Tech stack and conventions

## Stack
- Progressive Web App: React 19, TypeScript (strict), Vite.
- Styling: Tailwind CSS v4 with the custom retro theme in `src/styles/theme.css`.
- Stack format: JSON validated with Zod (`src/schema/`).
- Local data: IndexedDB through Dexie (`src/data/`).
- Offline: `vite-plugin-pwa` (Workbox) precaches the app shell.
- PDF bills: jsPDF, generated on the device.
- AI: one AWS Lambda behind API Gateway calling the Google Gemini REST API (free tier) with `fetch`, no SDK (`infra/`). Requests ask for JSON output. `GEMINI_API_KEY` and `GEMINI_MODEL_ID` are environment variables, never hard-coded. HTTP 500 and 503 are retried up to 3 times within 24 seconds. The optional `GEMINI_FALLBACK_MODEL_ID` is used for the last attempt. For `npm run dev`, a Vite middleware serves `/api/ai` with the same handler and reads `infra/.env` (git-ignored; copy `infra/.env.example`).
- Tests: Vitest for unit tests, fast-check for property-based tests.
- Hosting: AWS Amplify (static hosting).
- Storefront backend: AWS SAM (`infra/template.yaml`), one HTTP API, Lambda on Node 22, one on-demand DynamoDB table with TTL. Only published storefronts and customer orders are stored there.
- Images: the `images` table in IndexedDB (Dexie, additive version, keyed by `id`, indexed by `stackId`) holds photo blobs outside the stack JSON. A stack references photos through Image_Id keys, listed in `IMAGE_KEYS` in `src/photos/stripPhotos.ts`: a product's `imageId` and the storefront's `coverImageId` (`schemaVersion` 5, stamp-only migration from 4). The Photo_Pipeline in `src/photos/` decodes on the device, applies orientation, scales to at most 600 px (160 px minimum), encodes WebP (JPEG fallback) to at most 40,960 bytes and strips metadata. Limits live in `src/photos/constants.ts` and are shared with the server.
- Art: the Drawn_Pattern (`src/art/`) and the fan are generated in code. No new image, font or sound file was added for them.
- Fonts: self-hosted through `@fontsource` Latin files, `font-display: swap`, no outside font origin. Each theme loads only its own font files. Every font has a row in `CREDITS.md`.
- Content Security Policy (`buildCsp` in `vite.config.ts`): `img-src 'self' data: blob:` plus the storefront API origin so published photos load; `font-src 'self'`.
- Order alerts: the `alertLedger` table in IndexedDB (Dexie version 4, `&orderId, shopId, raisedAt`) holds one row per Order_Id already alerted, written before any alert channel runs. The `orderCache` table (version 5) shares poll results between tabs and is not part of backups. Alert settings are rows in `settings`.
- Poll intervals (`src/alerts/multiShopPoller.ts`): the open shop every 5 s, other shops every 10 s with 3 or fewer published shops and every 30 s with more. Up to 10% jitter, first requests spread by 500 ms, at most 2 requests in flight. Hidden app or a failed poll doubles the interval up to 5 min. Offline sends nothing. One tab polls at a time (Web Locks or a `localStorage` lease); other tabs read `orderCache`. Every poll sends the `since` cursor and an unchanged cursor returns an empty list.
- Local dev: an in-memory API with the same contract, so the whole storefront flow runs in two browser tabs without AWS.

## Folder layout
```
src/
  schema/      Zod schema for stacks, patches, order codes
  engine/      card renderer, components, actions, formula parser
  data/        Dexie database, repositories, backup/restore
  ai/          client for the build/edit Lambda, patch apply, repair loop
  share/       share links, order forms, order import, wa.me helpers
  storefront/  publish, public customer page, orders inbox, API client, in-memory API
    theme/     theme registry (the only file with literal customer-page style values)
    customerPage/  public page components and CSS, `DevelopImage.tsx` and `developLoop.ts` (photo develop effect), `dither.ts`
    server/    storefront service, including image endpoints
  photos/      photo pipeline, image store, magic bytes, limits, `stripPhotos.ts` (`IMAGE_KEYS`), `dither.ts` (re-export of `src/storefront/customerPage/dither.ts`)
  flip/        flip controller and `useFlip` hook for card turns
  art/         art drawn in code (Drawn_Pattern), no image files
  landing/     landing page gallery, starter stacks, returning flag
    page/      modern landing page (lazy-loaded chunk)
    stack/     landing card stack (`LandingStack.tsx`, card copy, `cards/`)
  alerts/      alert center, alert ledger, settings, channels, multi-shop poller
  copy/        Make it mine: copy payload, copy stack builder, family line
  bills/       bill templates and PDF generation
  stacks/      starter stacks (JSON)
  ui/          app shell, chat editor, retro widgets, `HomeDeck.tsx` (shipped; mounted in HomeScreen in `src/App.tsx`)
infra/         Lambda handler and deployment config
```

## Code rules
- TypeScript strict mode. No `any` unless commented with a reason.
- Pure functions for schema, formulas, patches, encoding and totals, so they are easy to property-test.
- Money is stored as integer minor units (paise or cents). Never use floats for money.
- Every module that parses outside input (AI output, share links, order codes, backup files) validates with Zod first.
- Keep components small. One component per file in `src/engine/components/`.
- Prefer browser APIs (Web Share, CompressionStream, Web Speech) with a fallback for each.
- Tap targets are at least 44px.
- Every API request and response is validated with Zod. Request bodies have a size limit.
- The server recalculates prices and totals from published products and never trusts client prices.

## Commands
- `npm run dev` start the dev server
- `npm run build` type-check and build
- `npm test` run unit and property tests
