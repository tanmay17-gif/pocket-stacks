---
inclusion: fileMatch
fileMatchPattern: ["src/schema/**", "src/engine/**", "src/ai/**", "src/stacks/**", "infra/**"]
---

# Stack schema rules

A stack is a JSON description of an app. A fixed engine draws it. The AI writes stacks, never code.

## Shape
- `schemaVersion` (number), `name`, `version`, optional `forkedFrom { name, version }`.
- `collections`: map of collection name to `{ fields: Field[] }`.
- `cards`: ordered list of `{ id, title, components: Component[] }`. The first card is home.
- `questions`: saved questions `{ id, label, from, where?, sort?, total? }`.
- `settings`: optional shop details (name, currency, WhatsApp number, bill note).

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
