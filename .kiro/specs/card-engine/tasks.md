# Implementation Plan: card-engine

## Tasks


- [x] 1. Zod schema
  - Create `src/schema/stack.ts` and `src/schema/migrations.ts`.
  - Write the full Zod schema: `StackSchema` with `version: z.number().int().min(1)` and `forkedFrom.version` of the same integer type (not string); `CollectionsSchema` with ≤ 10 key refine; `FieldSchema` as a discriminated union on `type` covering all 8 field types, with the `formula` arm using `.superRefine` to call `parseFormula` and add a `ZodIssue` on `FormulaError`; `ComponentSchema` as a discriminated union covering all 16 component types, with the `container` arm using `z.lazy`; `ButtonActionSchema` covering all 12 action types; `QuestionSchema`, `SettingsSchema`, `CardSchema`; and the 200 KB root `.refine`.
  - Export `loadStack(raw: unknown): Stack` — runs `migrate` then `StackSchema.parse`.
  - Write `src/schema/migrations.ts` with a no-op `migrate(raw, fromVersion)` placeholder and an explanatory comment describing the migration pattern.
  - Export all inferred TypeScript types: `Stack`, `Card`, `Component`, `Field`, `ButtonAction`, `Question`, `Settings`.
  - `StackSchema.parse(tailorTrackerJson)` succeeds (after Task 4 exists; run manually or in a quick test).
  - A synthetic stack with 30 cards, 10 collections of 40 fields, and 20 questions parses without error.
  - A stack with 31 cards throws a `ZodError`.
  - A component `{ type: "video" }` throws a `ZodError`.
  - A button action `{ type: "fly" }` throws a `ZodError`.
  - A stack JSON ≥ 200 KB throws a `ZodError`.
  - `npm run build` passes (no TypeScript errors).
  - _Requirements: REQ-SCH-001, REQ-SCH-002, REQ-SCH-003, REQ-SCH-004, REQ-SCH-005, REQ-SCH-006, REQ-SCH-007, REQ-SCH-008, REQ-SCH-009, REQ-SCH-010, REQ-SCH-011, REQ-SCH-012, REQ-SCH-013, REQ-SCH-014, REQ-SCH-015, REQ-SCH-016, REQ-SCH-017, REQ-SCH-018, REQ-SCH-019, REQ-SCH-020, REQ-SCH-021, REQ-FML-015, REQ-NFR-002, REQ-NFR-003, REQ-NFR-004_

- [x] 2. Formula parser
  - Create `src/engine/formula/types.ts`, `tokeniser.ts`, `parser.ts`, `evaluator.ts`, and `index.ts`.
  - Implement `tokeniser.ts`: `tokenise(expr: string): Token[]` — throws `FormulaError` immediately if `expr.length > 500`; produces `NUM`, `STR`, `IDENT`, `OP`, `LPAREN`, `RPAREN`, `COMMA`, `EOF` tokens; throws `FormulaError` on any unrecognised character.
  - Implement `parser.ts`: `parse(tokens: Token[]): ASTNode` — recursive descent following the grammar in DS-FML-004; tracks depth and throws `FormulaError("expression too deep")` at depth > 20; unknown identifiers throw `FormulaError`.
  - Implement `evaluator.ts`: `evaluate(node: ASTNode, ctx: Context, steps: Steps): number | string` — step counter throws after 1 000 visits; `sum(fieldName)` builds a child context per record and evaluates `formula`-type fields via their `expr` rather than reading the raw value (see DS-FML-005); division by zero and type mismatches throw `FormulaError`.
  - Wire the three stages together in `index.ts`, exporting `parseFormula` and `evalFormula` as the public API.
  - No `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML` anywhere in this module.
  - `evalFormula("2 + 3 * 4", ctx)` returns `14`.
  - `evalFormula("if(1, 'yes', 'no')", ctx)` returns `"yes"`.
  - `evalFormula("", ctx)` throws `FormulaError`.
  - `evalFormula("evil()", ctx)` throws `FormulaError`.
  - An expression of 501 characters throws `FormulaError` before any other processing.
  - `sum("balance")` with `balance` defined as a `formula` field (`price - advance`) correctly sums computed values, not raw record data.
  - `npm run build` passes.
  - _Requirements: REQ-FML-001, REQ-FML-002, REQ-FML-003, REQ-FML-004, REQ-FML-005, REQ-FML-006, REQ-FML-007, REQ-FML-008, REQ-FML-009, REQ-FML-010, REQ-FML-011, REQ-FML-012, REQ-FML-013, REQ-FML-014, REQ-FML-015, REQ-NFR-001, REQ-NFR-002, REQ-NFR-004_

- [x] 3. React renderer
  - Create `src/engine/useNavigation.ts`, `StackRenderer.tsx`, `CardRenderer.tsx`, `actions.ts`, and all 16 files in `src/engine/components/`.
  - Implement `useNavigation`: `history: string[]` state initialised to `[homeCardId]`; `goto` appends to history; `back` pops (no-op when length is 1); `canGoBack` is `history.length > 1`.
  - Implement `CardRenderer` with the retro card shell (`.retro-card`: `border: 2px solid #000`, `box-shadow: 3px 3px 0 #000`, `border-radius: 0`), a pixel-font `<h2>` title, and a conditional `←` back button (min-height 44 px); `ComponentSwitch` is an exhaustive `switch` on `component.type` enforced by TypeScript's discriminated union.
  - Implement `StackRenderer` with `useNavigation`, a CSS wipe `@keyframes` transition of 150–250 ms on card change, and a `prefers-reduced-motion` guard that sets the animation duration to `0ms`.
  - Implement all 16 component renderers (`TextC`, `TextInputC`, `NumberInputC`, `DatePickerC`, `DropdownC`, `CheckboxC`, `ButtonC`, `ListC`, `TableC`, `ContainerC`, `ImageC`, `PhotoC`, `ChartC`, `TimerC`, `QrC`, `FormC`) per DS-RND-004; every component must render without crashing on a valid prop set even if internal data is absent; use only `#000`/`#fff`.
  - Implement `runActions` in `actions.ts` with `goto` wired to `ctx.navigation.goto` and the remaining 11 action types stubbed as `console.warn`; no action throws.
  - `<StackRenderer stack={tailorTracker} />` mounts and shows "My Shop" (verified in browser with `npm run dev`).
  - Tapping "New Order" transitions to the `new-order` card within 250 ms.
  - Tapping `←` on `new-order` returns to `home`.
  - No `eval`, `new Function`, `innerHTML` with stack content, or `dangerouslySetInnerHTML` in any file under `src/engine/`.
  - All interactive elements are ≥ 44 px tall.
  - With `prefers-reduced-motion: reduce` emulated in the browser, card transitions are instant.
  - `npm run build` passes.
  - _Requirements: REQ-RND-001, REQ-RND-002, REQ-RND-003, REQ-RND-004, REQ-RND-005, REQ-RND-006, REQ-RND-007, REQ-RND-008, REQ-RND-009, REQ-RND-010, REQ-RND-011, REQ-RND-012, REQ-RND-013, REQ-RND-014, REQ-NFR-001, REQ-NFR-002_

- [x] 4. Tailor Tracker starter stack
  - Create `src/stacks/tailor-tracker.json` as a hand-written JSON file — no code generates it.
  - Set `"schemaVersion": 1` and `"version": 1` (integer, not string).
  - Include the `orders` collection with 10 fields: `customerName` (text, required), `phone` (text), `item` (text, required), `measurements` (text), `price` (money, required), `advance` (money), `dueDate` (date), `status` (dropdown with options `["Pending","Cutting","Stitching","Done","Delivered"]`), `paid` (checkbox), `balance` (formula, `expr: "price - advance"`).
  - Include the `materials` collection with 5 fields: `name` (text, required), `unit` (text), `stock` (number), `reorderAt` (number), `costPerUnit` (money).
  - Include all 5 cards in order: `home` ("My Shop"), `new-order` ("New Order"), `orders` ("Orders"), `order-detail` ("Order Detail"), `materials` ("Materials") with components and button actions as specified in DS-STK-003.
  - Include all 4 questions: `unpaid-orders`, `done-not-delivered`, `low-stock`, `total-outstanding` as specified in DS-STK-004.
  - Set `"settings": { "currency": "INR" }`.
  - `StackSchema.parse(require('./tailor-tracker.json'))` succeeds in a quick Node script.
  - `<StackRenderer stack={tailorTracker} />` mounts and shows the title "My Shop" (verified with Task 3 in place).
  - _Requirements: REQ-SCH-001, REQ-RND-001_

- [x] 5. Property-based tests
  - Create `src/engine/engine.test.ts`.
  - Build `stackArbitrary: fc.Arbitrary<Stack>` from individual card, component, field, and collection arbitraries; map through `StackSchema.parse` and filter to discard any that do not parse; keep all limit constraints inside the arbitraries to minimise discards.
  - Write the render-safety test: for each card `c` in each generated stack `s`, call `renderToStaticMarkup(<CardRenderer card={c} stack={s} navigation={stubNavigation} records={[]} setRecords={() => {}} />)`; assert no throw; run 100 times; no jsdom required.
  - Build `validExprArbitrary` using `fc.letrec` to generate random numeric-only ASTs (integers and `+`, `-`, `*` operators, with `/` only before a non-zero integer literal), print them to strings via `astToString`, then assert `evalFormula(expr, baseCtx)` does not throw; run 50 times.
  - Build `invalidExprArbitrary` using `fc.oneof` over at least five structurally invalid cases (empty string, unknown identifier, unbalanced paren, length > 500, characters outside the grammar); assert `parseFormula(expr)` throws an instance of `FormulaError` and nothing else; run 50 times.
  - `npm test` exits 0 with no failing assertions.
  - The render-safety property runs 100 times without a throw.
  - The valid-expression property runs 50 times without a throw.
  - The invalid-expression property runs 50 times with every trial throwing `FormulaError`.
  - No `jsdom` environment flag is needed in `vitest.config` for these tests.
  - _Requirements: REQ-TST-001, REQ-TST-002, REQ-TST-003, REQ-TST-004, REQ-TST-005, REQ-NFR-001_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3", "4"] },
    { "id": 2, "tasks": ["5"] }
  ]
}
```
