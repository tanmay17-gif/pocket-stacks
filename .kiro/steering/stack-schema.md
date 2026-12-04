---
inclusion: fileMatch
fileMatchPattern: ["src/schema/**", "src/engine/**", "src/ai/**", "src/stacks/**", "infra/**"]
---

# Stack schema rules

A stack is a JSON description of an app. A fixed engine draws it. The AI writes stacks, never code.

## Shape
- `schemaVersion` (number), `name`, `version`, optional `forkedFrom { name, version, from? }`. `from` holds the next ancestor with the same shape, up to 10 levels. Old single-level values stay valid. The chain survives backups, share links and copies.
- `collections`: map of collection name to `{ fields: Field[] }`.
- `cards`: ordered list of `{ id, title, components: Component[] }`. The first card is home.
- `questions`: saved questions `{ id, label, from, where?, sort?, total? }`.
- `settings`: optional shop details (name, currency, WhatsApp number, bill note).
- `storefront` (optional): shop details, `themeId` (non-empty string, at most 100 characters), up to 50 products and optional `copyPermission` (boolean). Absent means false. Only an owner switch at publish turns it on.
- Product `imageId` (optional): 22 to 64 characters from `A-Z a-z 0-9 _ -`, generated from at least 16 Web Crypto bytes. It links to a row in the `images` table. URLs and `data:` strings are rejected. The photo itself is never in the stack JSON.
- Storefront `coverImageId` (optional): same pattern and rules as a product `imageId` (22 to 64 characters from `A-Z a-z 0-9 _ -`), linking the shop cover photo to a row in the `images` table. URLs and `data:` strings are rejected.
- `IMAGE_KEYS` (`src/photos/stripPhotos.ts`) is `['imageId', 'coverImageId']`, the single list of keys that hold an Image_Id. Stripping for AI requests, share links, order-form links and forks reads this list, so none of them carry either key. A new Image_Id key must be added there.
## Storefront themes
- Canonical theme ids: `classic`, `modern`, `cafe`, `street`, `dark`.
- Legacy ids: `default` maps to `modern`, `warm` to `cafe`, `dark` to `dark`. Any unknown string resolves to the fallback `modern`.
- The schema keeps `themeId` a free string so old stacks and published storefronts stay valid. Resolution happens in `src/storefront/theme/themes.ts`.
- The AI may only return canonical ids. Other values are replaced before validation. The AI keeps existing `imageId` values for unchanged products and any `imageId` it invents is dropped.
- Share links, order-form links and forks never include `imageId` or `coverImageId`. The AI never receives or sets `coverImageId`; an edit keeps the stack's existing cover.

## Field types
`text`, `number`, `money`, `date`, `dropdown` (with `options`), `checkbox`, `photo`, `formula` (with `expr`).

## Components (the only allowed list)
`text`, `textInput`, `numberInput`, `datePicker`, `dropdown`, `checkbox`, `button`, `list`, `table`, `container`, `image`, `photo`, `chart`, `timer`, `qr`, `form`.

## Button actions (the only allowed list)
`goto`, `save`, `update`, `delete`, `set`, `calculate`, `message`, `makePdf`, `share`, `sendOrder`, `scanQr`, `exportBackup`.

## Formulas
- A tiny expression language: `+ - * /`, comparisons, `and`, `or`, `if(c, a, b)`, `sum(field)`, `count()`, `days(a, b)`.
- Parsed by the safe parser in `src/engine/formula/`. Never use `eval`, `new Function`, or dynamic `import` on stack content.

## Limits (enforced by the schema)
- At most 30 cards, 40 components per card, 10 collections, 40 fields per collection, 20 questions.
- Strings at most 500 characters. Whole stack at most 200 KB.
- Unknown keys are stripped. Unknown component or action types are rejected.

## Edits
- The AI edits a stack by returning patch operations (`addField`, `removeField`, `renameCard`, `addComponent`, `updateComponent`, `setFormula`, `addQuestion`, ...), not a full stack.
- Every patch has an inverse so Undo is exact.
- A patch is applied to a copy, validated, smoke-rendered, and only then saved as a new version.

## Migrations
- Bump `schemaVersion` when the shape changes and add a migration in `src/schema/migrations.ts`.
- Older stacks are migrated forward on load.
- Current `schemaVersion` is 5 (`CURRENT_SCHEMA_VERSION`). Version 3 rewrites a legacy `storefront.themeId` to its canonical id and changes nothing else. Version 4 allows the `forkedFrom` chain and `storefront.copyPermission` and only stamps the version. Version 5 allows the optional `storefront.coverImageId` and is a stamp-only migration from 4: it changes nothing else.

## Rewind
- Restoring a version makes the stored stack deeply equal to that version's snapshot, in one transaction.
- A restore adds one new version row (restore patch and its inverse) so Undo undoes it. It never deletes newer versions, so forward history stays reachable.
- A restore leaves records, orders, the publication and the image store unchanged.
