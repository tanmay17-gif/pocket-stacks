# Design: card-engine

## Overview

Three modules, three folders:

```
src/
  schema/          Zod schema, loadStack, migrations
  engine/
    formula/       tokeniser → parser → evaluator
    components/    16 component renderers (one file each)
    StackRenderer.tsx
    CardRenderer.tsx
    useNavigation.ts
    actions.ts
  stacks/
    tailor-tracker.json
```

Tests live in `src/engine/engine.test.ts`.

---

## DS-SCH — Stack schema (`src/schema/`)

### DS-SCH-001 — Top-level shape

```ts
// src/schema/stack.ts
export const StackSchema = z.object({
  schemaVersion: z.number().int().min(1),
  name:          z.string().min(1).max(500),
  version:       z.number().int().min(1),
  forkedFrom:    z.object({
                   name:    z.string(),
                   version: z.number().int().min(1),
                 }).optional(),
  collections:   CollectionsSchema,
  cards:         z.array(CardSchema).min(1).max(30),
  questions:     z.array(QuestionSchema).max(20),
  settings:      SettingsSchema.optional(),
})
.refine(
  s => JSON.stringify(s).length <= 204_800,
  { message: 'Stack exceeds 200 KB' }
)
```

`version` is a positive integer (e.g. `1`, `2`). The `forkedFrom.version` field uses the same type.

### DS-SCH-002 — Collections

```ts
const CollectionsSchema = z
  .record(
    z.string().min(1).max(100),
    z.object({ fields: z.array(FieldSchema).max(40) }),
  )
  .refine(obj => Object.keys(obj).length <= 10, {
    message: 'At most 10 collections',
  })
```

### DS-SCH-003 — Fields

Discriminated union on `type`. All arms share a base:

```ts
const FieldBase = {
  name:     z.string().min(1).max(100),
  label:    z.string().max(200).optional(),
  required: z.boolean().optional(),
}
```

| `type`     | extra keys on the arm                              |
|------------|----------------------------------------------------|
| `text`     | —                                                  |
| `number`   | —                                                  |
| `money`    | — (integer minor units; no extra schema key)       |
| `date`     | —                                                  |
| `dropdown` | `options: z.array(z.string()).max(50)`              |
| `checkbox` | —                                                  |
| `photo`    | —                                                  |
| `formula`  | `expr: z.string().max(500)` + parse-time check     |

The `formula` arm uses a `.superRefine` that calls `parseFormula(expr)` and adds an issue on `FormulaError`.

### DS-SCH-004 — Components

Discriminated union on `type`. All 16 arms:

| `type`        | required extra keys                                                     | constraints                        |
|---------------|-------------------------------------------------------------------------|------------------------------------|
| `text`        | `content: string`                                                       | max 500 chars                      |
| `textInput`   | `field: string`; optional `placeholder: string`                         | —                                  |
| `numberInput` | `field: string`; optional `placeholder: string`                         | —                                  |
| `datePicker`  | `field: string`                                                         | —                                  |
| `dropdown`    | `field: string`                                                         | —                                  |
| `checkbox`    | `field: string`; optional `label: string`                               | —                                  |
| `button`      | `label: string`; `actions: ButtonAction[]`                              | label max 100; actions max 10      |
| `list`        | `from: string`; `card: string`; optional `limit: number`                | limit max 500                      |
| `table`       | `from: string`; `columns: string[]`                                     | columns max 20                     |
| `container`   | `components: Component[]`                                               | max 20 (recursive type via `z.lazy`)|
| `image`       | `src: string`; optional `alt: string`                                   | src max 500                        |
| `photo`       | `field: string`                                                         | —                                  |
| `chart`       | `from: string`; `x: string`; `y: string`; `kind: "bar" \| "line"`      | —                                  |
| `timer`       | optional `label: string`; optional `durationField: string`             | —                                  |
| `qr`          | `value: string`                                                         | max 500                            |
| `form`        | `collection: string`; `fields: string[]`                                | fields max 40                      |

Unknown `type` values cause Zod to return a union parse error (discriminated union arms are exhaustive).

### DS-SCH-005 — Button actions

Discriminated union on `type`. All 12 arms:

| `type`         | required extra keys                               |
|----------------|---------------------------------------------------|
| `goto`         | `card: string`                                    |
| `save`         | `collection: string`                              |
| `update`       | `collection: string`; `id: string`               |
| `delete`       | `collection: string`; `id: string`               |
| `set`          | `field: string`; `value: string`                 |
| `calculate`    | `formula: string` (max 500); `into: string`      |
| `message`      | `template: string` (max 500)                     |
| `makePdf`      | `template: string` (max 500)                     |
| `share`        | `what: "stack" \| "card"`                        |
| `sendOrder`    | `collection: string`                              |
| `scanQr`       | `into: string`                                   |
| `exportBackup` | —                                                 |

### DS-SCH-006 — Saved questions

```ts
const QuestionSchema = z.object({
  id:    z.string().min(1).max(100),
  label: z.string().min(1).max(200),
  from:  z.string().min(1).max(100),
  where: z.string().max(500).optional(),
  sort:  z.object({
    field: z.string(),
    dir:   z.enum(['asc', 'desc']),
  }).optional(),
  total: z.string().max(500).optional(),
})
```

### DS-SCH-007 — Settings

```ts
const SettingsSchema = z.object({
  shopName: z.string().max(200).optional(),
  currency: z.string().length(3).optional(),
  whatsapp: z.string().max(20).optional(),
  billNote: z.string().max(500).optional(),
})
```

### DS-SCH-008 — `loadStack`

```ts
export function loadStack(raw: unknown): Stack
```

Steps:
1. Check `raw` has a numeric `schemaVersion`. Throw `ZodError` if missing.
2. Run `migrate(raw, schemaVersion)` from `migrations.ts` to reach the current version.
3. Return `StackSchema.parse(migrated)` — throws `ZodError` on failure.

### DS-SCH-009 — Migrations

`src/schema/migrations.ts` exports:

```ts
export function migrate(raw: unknown, fromVersion: number): unknown
```

For v1 this is a no-op. Each future migration is a function `migrateV1toV2`, `migrateV2toV3`, etc., chained by version number. Comments in the file explain the pattern.

### DS-SCH-010 — Limits summary

| Limit                 | Value    |
|-----------------------|----------|
| Cards per stack       | 30       |
| Components per card   | 40       |
| Container children    | 20       |
| Collections per stack | 10       |
| Fields per collection | 40       |
| Questions per stack   | 20       |
| Button actions        | 10       |
| Any string            | 500 chars|
| Whole stack JSON      | 200 KB   |

---

## DS-FML — Formula parser (`src/engine/formula/`)

### DS-FML-001 — Module layout

```
src/engine/formula/
  types.ts       Context, FormulaError, ASTNode union type
  tokeniser.ts   tokenise(expr: string): Token[]
  parser.ts      parse(tokens: Token[]): ASTNode
  evaluator.ts   evaluate(node: ASTNode, ctx: Context, steps: Steps): number | string
  index.ts       parseFormula, evalFormula (public API)
```

### DS-FML-002 — Types

```ts
// types.ts
export type Context = {
  fields:  Record<string, number | string>    // current record's field values
  records: Record<string, number | string>[]  // all records in collection
  now:     Date
}

export class FormulaError extends Error {
  constructor(message: string) { super(message) }
}

// AST node union — representative members:
export type ASTNode =
  | { kind: 'num';    value: number }
  | { kind: 'str';    value: string }
  | { kind: 'binop';  op: string; left: ASTNode; right: ASTNode }
  | { kind: 'unary';  op: '-';    operand: ASTNode }
  | { kind: 'if';     cond: ASTNode; then: ASTNode; else_: ASTNode }
  | { kind: 'sum';    field: string }
  | { kind: 'count' }
  | { kind: 'days';   a: ASTNode; b: ASTNode }
```

### DS-FML-003 — Tokeniser

`tokenise(expr)`:
- Throws `FormulaError` immediately if `expr.length > 500`.
- Produces tokens: `NUM`, `STR`, `IDENT`, `OP` (`+−*/=!<><=>=!=`), `LPAREN`, `RPAREN`, `COMMA`, `EOF`.
- Throws `FormulaError` on any unrecognised character.

### DS-FML-004 — Parser

`parse(tokens)`:
- Hand-written recursive descent.
- Tracks depth with a `depth` counter; throws `FormulaError("expression too deep")` if depth > 20 when descending into a sub-expression.
- Grammar (informal):

```
expr     → or
or       → and ('or' and)*
and      → compare ('and' compare)*
compare  → add (('='|'!='|'<'|'>'|'<='|'>=') add)?
add      → mul (('+' | '-') mul)*
mul      → unary (('*' | '/') unary)*
unary    → '-' unary | primary
primary  → NUM | STR | '(' expr ')' | call
call     → 'if' '(' expr ',' expr ',' expr ')'
         | 'sum' '(' IDENT ')'
         | 'count' '(' ')'
         | 'days' '(' expr ',' expr ')'
```

Unknown identifiers in the `call` position throw `FormulaError`.

### DS-FML-005 — Evaluator

`evaluate(node, ctx, steps)`:
- `steps` is a mutable `{ count: number }` object; incremented on every node visit; throws `FormulaError` after 1 000.
- Division by zero throws `FormulaError`.
- Type mismatches (e.g. adding a string to a number) throw `FormulaError`.
- `sum(fieldName)` behaviour:
  1. For each record `r` in `ctx.records`, build a child context `{ fields: r, records: ctx.records, now: ctx.now }`.
  2. Look up `fieldName` in `r`. If the matching collection field has `type: "formula"`, evaluate its `expr` with the child context instead of reading `r[fieldName]` directly. This ensures derived fields are computed per-record before aggregation.
  3. Sum all resulting numeric values; throw `FormulaError` if any value is non-numeric.
- `days(a, b)` parses values as ISO date strings and returns `Math.round((B − A) / 86_400_000)`.

### DS-FML-006 — Public API

```ts
// index.ts
export function parseFormula(expr: string): ASTNode
  // tokenise → parse; throws FormulaError on any error

export function evalFormula(expr: string, ctx: Context): number | string
  // tokenise → parse → evaluate with fresh steps counter; throws FormulaError
```

---

## DS-RND — Renderer (`src/engine/`)

### DS-RND-001 — Navigation hook

```ts
// useNavigation.ts
export function useNavigation(homeCardId: string): {
  currentCardId: string
  goto: (cardId: string) => void
  back: () => void
  canGoBack: boolean
}
```

State: `history: string[]` initialised to `[homeCardId]`. `currentCardId` is the last element. `goto` appends; `back` removes the last element (no-op when length is 1). `canGoBack` is `history.length > 1`.

### DS-RND-002 — `StackRenderer`

```tsx
// StackRenderer.tsx
export function StackRenderer({ stack }: { stack: Stack })
```

- Calls `useNavigation(stack.cards[0].id)`.
- Finds the current card by `currentCardId`.
- Wraps `CardRenderer` in a container with a CSS class that triggers the wipe animation on key change.
- Animation: `@keyframes` wipe, 150–250 ms, applied via `animation` property. When `matchMedia('(prefers-reduced-motion: reduce)').matches` is true, the animation duration is set to `0ms`.

### DS-RND-003 — `CardRenderer`

```tsx
// CardRenderer.tsx
export function CardRenderer({
  card,
  stack,
  navigation,
  records,
  setRecords,
}: CardRendererProps)
```

Renders:
1. A `<div className="retro-card">` — white bg, 2 px solid `#000` border, `box-shadow: 3px 3px 0 #000`, no border-radius.
2. A title bar: `<h2 className="font-pixel">` with `card.title`. If `navigation.canGoBack`, a `<button>` labelled `←` with `min-height: 44px` on the left.
3. `card.components.map(c => <ComponentSwitch ... />)`.

`ComponentSwitch` in `CardRenderer.tsx` maps `component.type` to the matching named component. It is an exhaustive switch; TypeScript enforces this via the discriminated union.

### DS-RND-004 — Component renderers

One file per component in `src/engine/components/`. Each is a named function component. Minimum prop signature:

```ts
type ComponentProps<T> = {
  component:  T
  stack:      Stack
  navigation: ReturnType<typeof useNavigation>
  record?:    Record<string, unknown>
  setRecord?: (r: Record<string, unknown>) => void
}
```

| File            | Element rendered                                                                   | Notes                                              |
|-----------------|------------------------------------------------------------------------------------|----------------------------------------------------|
| `TextC.tsx`     | `<p style={{ fontSize: '1rem' }}>`                                                 | Min 16 px                                          |
| `TextInputC.tsx`| `<input type="text" style={{ minHeight: 44 }}>`                                   | Controlled via `record`/`setRecord`                |
| `NumberInputC.tsx`| `<input type="number" inputMode="decimal" style={{ minHeight: 44 }}>`           | —                                                  |
| `DatePickerC.tsx`| `<input type="date" style={{ minHeight: 44 }}>`                                  | —                                                  |
| `DropdownC.tsx` | `<select style={{ minHeight: 44 }}>`                                               | Options from field def in `stack`                  |
| `CheckboxC.tsx` | `<label style={{ minHeight: 44 }}><input type="checkbox"></label>`                | Pixel-font label                                   |
| `ButtonC.tsx`   | `<button className="retro-btn">`                                                   | On click: `runActions`; `:active` inverts colors   |
| `ListC.tsx`     | `<ul>` with `<li>` per row                                                         | Renders up to `limit` rows; each row tappable      |
| `TableC.tsx`    | `<table>` with `border: '2px solid #000'` and `borderCollapse: 'collapse'`         | Columns from `component.columns`                   |
| `ContainerC.tsx`| `<div>` recursively rendering `component.components` via `ComponentSwitch`         | —                                                  |
| `ImageC.tsx`    | `<img style={{ maxWidth: '100%' }}>`                                               | `alt` passed through                               |
| `PhotoC.tsx`    | `<input type="file" accept="image/*" capture="environment">`                       | —                                                  |
| `ChartC.tsx`    | `<svg>` bar or line chart                                                           | Black strokes; no external library                 |
| `TimerC.tsx`    | `<time>` updated by `setInterval`                                                   | Counts up; clears interval on unmount              |
| `QrC.tsx`       | `<svg>` QR code                                                                     | Pure-JS encoder; no canvas                         |
| `FormC.tsx`     | `<form>` wrapping the listed fields via `ComponentSwitch`                           | Fields from `component.fields`                     |

### DS-RND-005 — Action runner

```ts
// actions.ts
export type ActionContext = {
  stack:      Stack
  navigation: ReturnType<typeof useNavigation>
  record:     Record<string, unknown>
  setRecord:  (r: Record<string, unknown>) => void
}

export function runActions(
  actions: ButtonAction[],
  ctx: ActionContext,
): void
```

Executes each action in order:
- `goto`: calls `ctx.navigation.goto(action.card)`.
- All 11 other types: `console.warn('Action not yet implemented:', action.type)`.

No action throws; errors are caught and warned.

### DS-RND-006 — Retro style checklist

All rendered elements follow `retro-style.md`:

- Palette: `#000` and `#fff` only.
- `.retro-card`: `border: 2px solid #000`, `box-shadow: 3px 3px 0 #000`, `border-radius: 0`.
- `.retro-btn`: `border-radius: 6px`, `minHeight: 44px`, `font-family: var(--font-pixel)`, `background: #fff`, `color: #000`; on `:active` background becomes `#000`, color becomes `#fff`.
- Pixel font (`font-pixel`) for titles and buttons; body font (`font-body`) for content text.
- Transition: CSS `@keyframes` wipe or dissolve, 150–250 ms; `prefers-reduced-motion` guard sets duration to `0ms`.

---

## DS-STK — Tailor Tracker starter stack (`src/stacks/tailor-tracker.json`)

A hand-written JSON file. Must pass `StackSchema.parse()`. Values below are the canonical content.

### DS-STK-001 — Top-level metadata

```json
{
  "schemaVersion": 1,
  "name": "Tailor Tracker",
  "version": 1,
  "settings": { "currency": "INR" }
}
```

### DS-STK-002 — Collections

**`orders`** (10 fields):

| name            | type      | notes                                                              |
|-----------------|-----------|--------------------------------------------------------------------|
| `customerName`  | text      | required                                                           |
| `phone`         | text      | —                                                                  |
| `item`          | text      | required                                                           |
| `measurements`  | text      | —                                                                  |
| `price`         | money     | required                                                           |
| `advance`       | money     | —                                                                  |
| `dueDate`       | date      | —                                                                  |
| `status`        | dropdown  | options: `["Pending","Cutting","Stitching","Done","Delivered"]`    |
| `paid`          | checkbox  | —                                                                  |
| `balance`       | formula   | expr: `price - advance`                                            |

**`materials`** (5 fields):

| name         | type   | notes    |
|--------------|--------|----------|
| `name`       | text   | required |
| `unit`       | text   | —        |
| `stock`      | number | —        |
| `reorderAt`  | number | —        |
| `costPerUnit`| money  | —        |

### DS-STK-003 — Cards

1. **`home`** — title `"My Shop"`:
   - `text` component: `"Welcome to your shop."`
   - `button`: `"New Order"` → `[{ type: "goto", card: "new-order" }]`
   - `button`: `"All Orders"` → `[{ type: "goto", card: "orders" }]`
   - `button`: `"Materials"` → `[{ type: "goto", card: "materials" }]`
   - `list`: `from: "orders"`, `card: "order-detail"`, `limit: 5`

2. **`new-order`** — title `"New Order"`:
   - `form`: `collection: "orders"`, fields: `[customerName, phone, item, measurements, price, advance, dueDate, status]`
   - `button`: `"Save"` → `[{ type: "save", collection: "orders" }, { type: "goto", card: "home" }]`

3. **`orders`** — title `"Orders"`:
   - `table`: `from: "orders"`, `columns: ["customerName","item","status","balance"]`
   - `button`: `"← Back"` → `[{ type: "goto", card: "home" }]`

4. **`order-detail`** — title `"Order Detail"`:
   - `text` components for each of the 10 order fields (labels only; actual data binding is a renderer concern)
   - `button`: `"Mark Done"` → `[{ type: "set", field: "status", value: "Done" }, { type: "goto", card: "orders" }]`
   - `button`: `"← Back"` → `[{ type: "goto", card: "orders" }]`

5. **`materials`** — title `"Materials"`:
   - `table`: `from: "materials"`, `columns: ["name","stock","reorderAt"]`
   - `button`: `"← Back"` → `[{ type: "goto", card: "home" }]`

### DS-STK-004 — Questions

| id                   | label                   | from        | where            | total           |
|----------------------|-------------------------|-------------|------------------|-----------------|
| `unpaid-orders`      | `"Unpaid orders"`       | `orders`    | `paid = 0`       | —               |
| `done-not-delivered` | `"Done, not delivered"` | `orders`    | `status = 'Done'`| —               |
| `low-stock`          | `"Low stock"`           | `materials` | `stock < reorderAt`| —             |
| `total-outstanding`  | `"Total outstanding"`   | `orders`    | —                | `sum(balance)`  |

---

## DS-TST — Property-based tests (`src/engine/engine.test.ts`)

### DS-TST-001 — Render-safety test

```ts
// No jsdom required: uses react-dom/server renderToStaticMarkup
import { renderToStaticMarkup } from 'react-dom/server'

fc.assert(
  fc.property(stackArbitrary, stack => {
    for (const card of stack.cards) {
      expect(() =>
        renderToStaticMarkup(
          <CardRenderer
            card={card}
            stack={stack}
            navigation={stubNavigation}
            records={[]}
            setRecords={() => {}}
          />
        )
      ).not.toThrow()
    }
  }),
  { numRuns: 100 }
)
```

`stubNavigation` is a plain object matching the `useNavigation` return type with no-op functions and `canGoBack: false`. Because `renderToStaticMarkup` runs synchronously in Node without a DOM, no jsdom configuration is needed.

### DS-TST-002 — Stack arbitrary

`stackArbitrary: fc.Arbitrary<Stack>` is built from scratch:

1. `cardArbitrary`: `fc.record({ id: fc.string({minLength:1,maxLength:10}), title: fc.string({minLength:1,maxLength:50}), components: fc.array(componentArbitrary, { maxLength: 40 }) })`.
2. `componentArbitrary`: `fc.oneof` over 16 concrete component generators (each returning a discriminated union value with plausible random sub-fields).
3. `stackArbitrary`: `fc.record({ schemaVersion: fc.constant(1), name: fc.string(...), version: fc.integer({min:1}), collections: ..., cards: fc.array(cardArbitrary, {minLength:1, maxLength:30}), questions: fc.array(..., {maxLength:20}), settings: fc.option(settingsArbitrary) })`, then mapped through `StackSchema.parse` and filtered with `.filter(Boolean)`.

### DS-TST-003 — Valid expression arbitrary

Built by constructing random ASTs, then printing them to expression strings with an `astToString` function:

```ts
// Numeric-only AST arbitrary, capped at depth 4 to stay within the 20-deep limit.
// "/" appears only with a non-zero integer literal as its right-hand operand,
// so evaluation never hits division by zero.
const numArbitrary = fc.integer({ min: -1000, max: 1000 })
  .filter(n => n !== 0)
  .map(v => ({ kind: 'num', value: v } as ASTNode))

const astArbitrary: fc.Arbitrary<ASTNode> = fc.letrec(tie => ({
  node: fc.oneof(
    { depthFactor: 0.5 },
    numArbitrary,
    fc.tuple(
      tie('node'),
      fc.constantFrom('+', '-', '*'),
      tie('node'),
    ).map(([left, op, right]) => ({ kind: 'binop', op, left, right } as ASTNode)),
    fc.tuple(
      tie('node'),
      numArbitrary,                    // divisor: always a non-zero literal
    ).map(([left, right]) => ({ kind: 'binop', op: '/', left, right } as ASTNode)),
  ),
})).node

const validExprArbitrary = astArbitrary.map(astToString)
```

`astToString` is a pure function that serialises an `ASTNode` back to an expression string the parser will accept.

### DS-TST-004 — Invalid expression arbitrary

```ts
const invalidExprArbitrary = fc.oneof(
  fc.constant(''),                                        // empty
  fc.constant('unknown_fn()'),                            // unknown identifier
  fc.constant('((1 + 2'),                                 // unbalanced paren
  fc.string({ minLength: 501, maxLength: 600 }),          // over length limit
  fc.string({ minLength: 1, maxLength: 20 })
    .filter(s => !/^[0-9+\-*\/() 'ifsumorcdayntg,.<>=!]+$/.test(s)),  // chars outside grammar
)
```

### DS-TST-005 — Formula property assertions

```ts
// Valid: never throws
fc.assert(
  fc.property(validExprArbitrary, fc.constant(baseCtx), (expr, ctx) => {
    expect(() => evalFormula(expr, ctx)).not.toThrow()
  }),
  { numRuns: 50 }
)

// Invalid: always throws FormulaError
fc.assert(
  fc.property(invalidExprArbitrary, expr => {
    let threw: unknown
    try { parseFormula(expr) } catch (e) { threw = e }
    expect(threw).toBeInstanceOf(FormulaError)
  }),
  { numRuns: 50 }
)
```

`baseCtx` is a `Context` with empty `fields`, `records: []`, and `now: new Date('2025-01-01')`.

---

## File map

```
src/
  schema/
    stack.ts              ← StackSchema, loadStack, exported TS types
    migrations.ts         ← version migrations (initially a no-op)
  engine/
    StackRenderer.tsx     ← top-level renderer, wipe transition
    CardRenderer.tsx      ← single card + ComponentSwitch
    useNavigation.ts      ← go-to / back hook
    actions.ts            ← runActions (goto wired; 11 stubs)
    engine.test.ts        ← property-based tests
    components/
      TextC.tsx
      TextInputC.tsx
      NumberInputC.tsx
      DatePickerC.tsx
      DropdownC.tsx
      CheckboxC.tsx
      ButtonC.tsx
      ListC.tsx
      TableC.tsx
      ContainerC.tsx
      ImageC.tsx
      PhotoC.tsx
      ChartC.tsx
      TimerC.tsx
      QrC.tsx
      FormC.tsx
    formula/
      types.ts            ← Context, FormulaError, ASTNode
      tokeniser.ts        ← tokenise()
      parser.ts           ← parse()
      evaluator.ts        ← evaluate()
      index.ts            ← parseFormula, evalFormula
  stacks/
    tailor-tracker.json   ← hand-written starter stack
```
