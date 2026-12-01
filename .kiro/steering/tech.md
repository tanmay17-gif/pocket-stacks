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
- AI: one AWS Lambda behind API Gateway calling Amazon Bedrock (`infra/`). The model ID is config, never hard-coded.
- Tests: Vitest for unit tests, fast-check for property-based tests.
- Hosting: AWS Amplify (static hosting).

## Folder layout
```
src/
  schema/      Zod schema for stacks, patches, order codes
  engine/      card renderer, components, actions, formula parser
  data/        Dexie database, repositories, backup/restore
  ai/          client for the build/edit Lambda, patch apply, repair loop
  share/       share links, order forms, order import, wa.me helpers
  bills/       bill templates and PDF generation
  stacks/      starter stacks (JSON)
  ui/          app shell, chat editor, retro widgets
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

## Commands
- `npm run dev` start the dev server
- `npm run build` type-check and build
- `npm test` run unit and property tests
