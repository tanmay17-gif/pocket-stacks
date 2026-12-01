# Tasks: card-engine

Tasks are ordered by dependency. Each task lists the files it creates or modifies, the requirements it satisfies, and an explicit done condition.

---

## Task 1 — Zod schema

**Files**
- `src/schema/stack.ts` (create)
- `src/schema/migrations.ts` (create)

**What to build**

Implement the full Zod schema described in `design.md` §DS-SCH, covering:
- `StackSchema` with `version: z.number().int().min(1)` and `forkedFrom.version` of the same type (integer, not string).
- `CollectionsSchema` with the ≤ 10 key refine.
- `FieldSchema` as a discriminated union on `type` covering all 8 types. The `formula` arm uses `.superRefine` to call `parseFormula` and add a ZodIssue on `FormulaError`. *(Import `parseFormula` from `src/engine/formula/index.ts`. The formula module must exist before this refine can be tested end-to-end, but the import can be a stub returning a no-op until Task 2 is done.)*
- `ComponentSchema` as a discriminated union on `type` covering all 16 types. The `container` arm uses `z.lazy` for its `components` array.
- `ButtonActionSchema` as a discriminated union on `type` covering all 12 types.
- `QuestionSchema`, `SettingsSchema`, `CardSchema`.
- The 200 KB root `.refine`.
- `loadStack(raw: unknown): Stack` running `migrate` then `StackSchema.parse`.
- `src/schema/migrations.ts` with a no-op `migrate(raw, fromVersion)` and an explanatory comment.
- Export all inferred TypeScript types: `Stack`, `Card`, `Component`, `Field`, `ButtonAction`, `Question`, `Settings`.

**Done when**
- [ ] `StackSchema.parse(tailorTrackerJson)` succeeds (after Task 4 exists; run manually or in a quick test).
- [ ] A synthetic stack with 30 cards, 10 collections of 40 fields, 20 questions parses without error.
- [ ] A stack with 31 cards throws a `ZodError`.
- [ ] A component `{ type: "video" }` throws a `ZodError`.
- [ ] A button action `{ type: "fly" }` throws a `ZodError`.
- [ ] A stack JSON ≥ 200 KB throws a `ZodError`.
- [ ] `npm run build` passes (no TypeScript errors).

**Requirements satisfied**: REQ-SCH-001 through REQ-SCH-021, REQ-FML-015, REQ-NFR-002, REQ-NFR-003, REQ-NFR-004.

---

## Task 2 — Formula parser

**Files**
- `src/engine/formula/types.ts` (create)
- `src/engine/formula/tokeniser.ts` (create)
- `src/engine/formula/parser.ts` (create)
- `src/engine/formula/evaluator.ts` (create)
- `src/engine/formula/index.ts` (create)

**What to build**

Implement the three-stage pipeline described in `design.md` §DS-FML:

1. **`tokeniser.ts`** — `tokenise(expr: string): Token[]`
   - Throws `FormulaError` immediately if `expr.length > 500`.
   - Produces `NUM`, `STR`, `IDENT`, `OP`, `LPAREN`, `RPAREN`, `COMMA`, `EOF`.
   - Throws `FormulaError` on unrecognised characters.

2. **`parser.ts`** — `parse(tokens: Token[]): ASTNode`
   - Recursive descent following the grammar in §DS-FML-004.
   - Tracks depth; throws `FormulaError("expression too deep")` at depth > 20.
   - Unknown identifiers throw `FormulaError`.

3. **`evaluator.ts`** — `evaluate(node: ASTNode, ctx: Context, steps: Steps): number | string`
   - Steps counter; throws after 1 000 visits.
   - `sum(fieldName)`: for each record in `ctx.records`, builds a child context and evaluates any `formula`-type field via its `expr` rather than reading the raw value. Sum the results. See §DS-FML-005 for the full algorithm.
   - Division by zero and type mismatches throw `FormulaError`.

4. **`index.ts`** — `parseFormula` and `evalFormula` as the public API.

No `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML`.

**Done when**
- [ ] `evalFormula("2 + 3 * 4", ctx)` returns `14`.
- [ ] `evalFormula("if(1, 'yes', 'no')", ctx)` returns `"yes"`.
- [ ] `evalFormula("", ctx)` throws `FormulaError`.
- [ ] `evalFormula("evil()", ctx)` throws `FormulaError`.
- [ ] An expression of 501 characters throws `FormulaError` before any other processing.
- [ ] `sum("balance")` with `balance` being a `formula` field (`price - advance`) correctly sums computed values, not raw record data.
- [ ] `npm run build` passes.

**Requirements satisfied**: REQ-FML-001 through REQ-FML-015, REQ-NFR-001, REQ-NFR-002, REQ-NFR-004.

---

## Task 3 — React renderer

**Files**
- `src/engine/useNavigation.ts` (create)
- `src/engine/StackRenderer.tsx` (create)
- `src/engine/CardRenderer.tsx` (create)
- `src/engine/actions.ts` (create)
- `src/engine/components/TextC.tsx` (create)
- `src/engine/components/TextInputC.tsx` (create)
- `src/engine/components/NumberInputC.tsx` (create)
- `src/engine/components/DatePickerC.tsx` (create)
- `src/engine/components/DropdownC.tsx` (create)
- `src/engine/components/CheckboxC.tsx` (create)
- `src/engine/components/ButtonC.tsx` (create)
- `src/engine/components/ListC.tsx` (create)
- `src/engine/components/TableC.tsx` (create)
- `src/engine/components/ContainerC.tsx` (create)
- `src/engine/components/ImageC.tsx` (create)
- `src/engine/components/PhotoC.tsx` (create)
- `src/engine/components/ChartC.tsx` (create)
- `src/engine/components/TimerC.tsx` (create)
- `src/engine/components/QrC.tsx` (create)
- `src/engine/components/FormC.tsx` (create)

**What to build**

Implement the renderer as described in `design.md` §DS-RND:

1. **`useNavigation.ts`**: `history: string[]` state, `goto` appends, `back` pops (no-op at root), `canGoBack` is `history.length > 1`.

2. **`CardRenderer.tsx`**: `.retro-card` shell, pixel-font `<h2>` title, conditional `←` back button (≥ 44 px), `ComponentSwitch` for each component. `ComponentSwitch` is an exhaustive switch on `component.type`; TypeScript enforces exhaustiveness.

3. **`StackRenderer.tsx`**: `useNavigation`, find current card, wrap `CardRenderer` in a container that applies a CSS wipe `@keyframes` of 150–250 ms on card change. Guard with `prefers-reduced-motion`: when the media query matches, set animation duration to `0ms`.

4. **All 16 component files**: follow the per-component spec in §DS-RND-004. Every component must render without crashing when optional data is absent. Use only `#000` / `#fff`; no other colors.

5. **`actions.ts`**: `runActions` wires `goto` to `ctx.navigation.goto`. All other 11 action types call `console.warn`. No action throws.

Style constraints:
- `.retro-card`: `border: '2px solid #000'`, `boxShadow: '3px 3px 0 #000'`, `borderRadius: 0`.
- `.retro-btn`: `borderRadius: 6`, `minHeight: 44`, pixel font, inverts on `:active`.
- Body text ≥ 16 px. Tap targets ≥ 44 px.

**Done when**
- [ ] `<StackRenderer stack={tailorTracker} />` mounts and shows "My Shop" (verified in browser with `npm run dev`).
- [ ] Tapping "New Order" transitions to the `new-order` card within 250 ms.
- [ ] Tapping `←` on `new-order` returns to `home`.
- [ ] No `eval`, `new Function`, `innerHTML` with stack content, or `dangerouslySetInnerHTML` in any file under `src/engine/`.
- [ ] All interactive elements are ≥ 44 px tall.
- [ ] With `prefers-reduced-motion: reduce` emulated in the browser, card transitions are instant.
- [ ] `npm run build` passes.

**Requirements satisfied**: REQ-RND-001 through REQ-RND-014, REQ-NFR-001, REQ-NFR-002.

---

## Task 4 — Tailor Tracker starter stack

**Files**
- `src/stacks/tailor-tracker.json` (create)

**What to build**

Write the JSON as specified in `design.md` §DS-STK. The file must be valid JSON and must pass `StackSchema.parse()` with no code generating it — it is hand-written.

Key values to match exactly:
- `"schemaVersion": 1`, `"version": 1` (integer, not string).
- Both collections (`orders` with 10 fields including the `balance` formula, `materials` with 5 fields).
- All 5 cards in order: `home`, `new-order`, `orders`, `order-detail`, `materials`.
- All 4 questions: `unpaid-orders`, `done-not-delivered`, `low-stock`, `total-outstanding`.
- `"settings": { "currency": "INR" }`.

**Done when**
- [ ] `StackSchema.parse(require('./tailor-tracker.json'))` succeeds in a quick Node script.
- [ ] `<StackRenderer stack={tailorTracker} />` mounts and shows the title "My Shop" (verified with Task 3 in place).

**Requirements satisfied**: REQ-SCH-001 (via parsing), REQ-RND-001 (via mounting).

---

## Task 5 — Property-based tests

**Files**
- `src/engine/engine.test.ts` (create)

**What to build**

Implement the three property-based test suites described in `design.md` §DS-TST. All tests must pass with `npm test`.

1. **Stack arbitrary** (`stackArbitrary`): Build `fc.Arbitrary<Stack>` from individual card, component, field, and collection arbitraries. Map through `StackSchema.parse` and use `.filter` to discard any that do not parse (e.g. because a generated formula field fails to parse). Keep all limit constraints (30 cards, 40 components, etc.) inside the arbitraries to minimise discards.

2. **Render-safety test**: For each card in each generated stack, call `renderToStaticMarkup(<CardRenderer card={c} stack={s} navigation={stubNavigation} records={[]} setRecords={() => {}} />)`. Assert no throw. Run 100 times. No jsdom needed; `renderToStaticMarkup` runs in Node.

3. **Valid-expression arbitrary** (`validExprArbitrary`): Build random ASTs with `fc.letrec`, print them to strings with `astToString`, then assert `evalFormula(expr, baseCtx)` does not throw. Run 50 times.

4. **Invalid-expression arbitrary** (`invalidExprArbitrary`): Use `fc.oneof` over at least five structurally invalid cases (empty string, unknown identifier, unbalanced paren, length > 500, characters outside the grammar). Assert `parseFormula(expr)` throws an instance of `FormulaError` and nothing else. Run 50 times.

**Done when**
- [ ] `npm test` exits 0 with no failing assertions.
- [ ] The render-safety property runs 100 times without a throw.
- [ ] The valid-expression property runs 50 times without a throw.
- [ ] The invalid-expression property runs 50 times with every trial throwing `FormulaError`.
- [ ] No `jsdom` environment flag is needed in `vitest.config` for these tests.

**Requirements satisfied**: REQ-TST-001 through REQ-TST-005, REQ-NFR-001.
