# Requirements: card-engine

## Overview

The card engine is the core of Pocket Stacks. It owns three concerns:

1. **Schema** — Zod types describing every valid stack.
2. **Formula parser** — a safe expression evaluator with no `eval` or `new Function`.
3. **Renderer** — a React component tree that draws any valid stack as tappable retro cards with go-to navigation.

Out of scope for this spec: local storage / IndexedDB, AI, WhatsApp helpers, bills and PDF.

---

## Functional requirements

### REQ-SCH-001 — Top-level stack shape
WHEN a JSON value is passed to `loadStack`, THEN the system SHALL accept it only if it contains `schemaVersion` (positive integer), `name` (1–500 chars), `version` (positive integer), `collections`, `cards`, and `questions`, and SHALL reject it otherwise.

### REQ-SCH-002 — Optional fork reference
IF a stack was derived from another stack, THEN the system SHALL accept an optional `forkedFrom` object with `name` (string) and `version` (positive integer), and SHALL otherwise omit the field.

### REQ-SCH-003 — Collections shape
WHEN a stack is parsed, THEN the system SHALL accept `collections` as a string-keyed map where each value contains a `fields` array, and SHALL reject any `collections` value that is not a plain object.

### REQ-SCH-004 — Collections limit
WHEN a stack is parsed, THEN the system SHALL reject any `collections` map with more than 10 keys.

### REQ-SCH-005 — Field types
WHEN a field is parsed, THEN the system SHALL accept exactly one of the following `type` values: `text`, `number`, `money`, `date`, `dropdown`, `checkbox`, `photo`, `formula`, and SHALL reject any other value.

### REQ-SCH-006 — Dropdown field options
WHEN a field of type `dropdown` is parsed, THEN the system SHALL require an `options` array of strings with at most 50 entries, and SHALL reject the field if `options` is absent or exceeds 50 entries.

### REQ-SCH-007 — Formula field expression
WHEN a field of type `formula` is parsed, THEN the system SHALL require an `expr` string of at most 500 characters, SHALL attempt to parse `expr` with the formula parser, and SHALL reject the stack if parsing fails.

### REQ-SCH-008 — Shared field properties
WHEN any field is parsed, THEN the system SHALL accept a `name` (1–100 chars, required), an optional `label` (at most 200 chars), and an optional `required` boolean on every field type.

### REQ-SCH-009 — Component types
WHEN a component is parsed, THEN the system SHALL accept exactly the 16 `type` values: `text`, `textInput`, `numberInput`, `datePicker`, `dropdown`, `checkbox`, `button`, `list`, `table`, `container`, `image`, `photo`, `chart`, `timer`, `qr`, `form`, and SHALL reject any other value.

### REQ-SCH-010 — Component key constraints
WHEN a component is parsed, THEN the system SHALL enforce the per-type required keys listed in the design (§DS-SCH-004) and SHALL strip unknown keys.

### REQ-SCH-011 — Button action types
WHEN a button action is parsed, THEN the system SHALL accept exactly the 12 `type` values: `goto`, `save`, `update`, `delete`, `set`, `calculate`, `message`, `makePdf`, `share`, `sendOrder`, `scanQr`, `exportBackup`, and SHALL reject any other value.

### REQ-SCH-012 — Card shape
WHEN a card is parsed, THEN the system SHALL require `id` (1–100 chars), `title` (1–200 chars), and a `components` array of at most 40 entries.

### REQ-SCH-013 — Card count limit
WHEN a stack is parsed, THEN the system SHALL require at least 1 card and SHALL reject stacks with more than 30 cards.

### REQ-SCH-014 — Fields per collection limit
WHEN a collection is parsed, THEN the system SHALL reject any `fields` array with more than 40 entries.

### REQ-SCH-015 — Questions shape
WHEN a question is parsed, THEN the system SHALL require `id` (1–100 chars), `label` (1–200 chars), `from` (1–100 chars), and SHALL accept optional `where` (formula string, max 500 chars), optional `sort` (`{ field, dir: "asc"|"desc" }`), and optional `total` (formula string, max 500 chars).

### REQ-SCH-016 — Questions count limit
WHEN a stack is parsed, THEN the system SHALL reject stacks with more than 20 questions.

### REQ-SCH-017 — Settings shape
WHEN a stack contains `settings`, THEN the system SHALL accept optional `shopName` (max 200 chars), optional `currency` (exactly 3 chars, ISO 4217), optional `whatsapp` (max 20 chars), and optional `billNote` (max 500 chars).

### REQ-SCH-018 — String length limit
WHEN any string field in a stack is parsed, THEN the system SHALL reject any string longer than 500 characters.

### REQ-SCH-019 — Whole-stack size limit
WHEN a stack is parsed, THEN the system SHALL reject any stack whose JSON serialisation exceeds 200 KB (204 800 bytes).

### REQ-SCH-020 — Unknown keys stripped
WHEN any object in a stack is parsed, THEN the system SHALL silently strip unknown keys and SHALL NOT carry them into the validated output.

### REQ-SCH-021 — Migration on load
WHEN `loadStack` receives a stack whose `schemaVersion` is less than the current version, THEN the system SHALL run all required migration functions in order before validation, and SHALL reject the stack if any migration fails.

---

### REQ-FML-001 — No dynamic evaluation
WHEN any formula is evaluated, THEN the system SHALL NOT use `eval`, `new Function`, `innerHTML` with formula content, or `dangerouslySetInnerHTML`.

### REQ-FML-002 — Supported literals
WHEN a formula is parsed, THEN the system SHALL accept integer literals, decimal number literals, and single-quoted string literals (`'...'`).

### REQ-FML-003 — Arithmetic operators
WHEN a formula is parsed, THEN the system SHALL accept `+`, `-`, `*`, `/` with standard left-associative precedence and SHALL accept unary `-`.

### REQ-FML-004 — Comparison operators
WHEN a formula is evaluated, THEN the system SHALL evaluate `=`, `!=`, `<`, `>`, `<=`, `>=` and SHALL return `1` for true and `0` for false.

### REQ-FML-005 — Logical operators
WHEN a formula is parsed, THEN the system SHALL accept the keywords `and` and `or` (lowercase only) as logical connectives.

### REQ-FML-006 — Built-in function: if
WHEN `if(cond, then, else)` is evaluated, THEN the system SHALL return the `then` value when `cond` is not `0` and the `else` value otherwise.

### REQ-FML-007 — Built-in function: sum
WHEN `sum(fieldName)` is evaluated, THEN the system SHALL:
1. Evaluate any `formula` fields named `fieldName` on each record in `ctx.records` using those records' own field values.
2. Sum the resulting numeric values across all records.

### REQ-FML-008 — Built-in function: count
WHEN `count()` is evaluated, THEN the system SHALL return the number of records in `ctx.records`.

### REQ-FML-009 — Built-in function: days
WHEN `days(dateA, dateB)` is evaluated, THEN the system SHALL return the integer number of days from `dateA` to `dateB`.

### REQ-FML-010 — Unknown identifier rejection
WHEN a formula contains an identifier that is not `if`, `sum`, `count`, or `days`, THEN the system SHALL throw `FormulaError` during parsing.

### REQ-FML-011 — Length limit
WHEN `evalFormula` or `parseFormula` is called with an expression longer than 500 characters, THEN the system SHALL throw `FormulaError` immediately before tokenising.

### REQ-FML-012 — AST depth limit
WHEN a formula is parsed, THEN the system SHALL throw `FormulaError("expression too deep")` if the AST depth exceeds 20.

### REQ-FML-013 — Evaluation step limit
WHEN a formula is evaluated, THEN the system SHALL throw `FormulaError` after 1 000 AST node visits.

### REQ-FML-014 — Pure evaluation
WHEN `evalFormula` is called, THEN the function SHALL be pure: no I/O, no DOM access, no mutation of `ctx`.

### REQ-FML-015 — Formula parse at schema load
WHEN `loadStack` encounters a `formula` field, THEN the system SHALL parse its `expr` with the formula parser during schema validation and SHALL reject the stack if parsing fails.

---

### REQ-RND-001 — StackRenderer entry point
WHEN `<StackRenderer stack={s} />` is mounted, THEN the system SHALL display the first card in `s.cards` and SHALL NOT throw.

### REQ-RND-002 — go-to navigation
WHEN a `goto` button action fires, THEN the system SHALL display the target card within one render cycle and SHALL push the previous card onto the navigation history.

### REQ-RND-003 — Back navigation
WHEN the back button is tapped, THEN the system SHALL display the previous card from the navigation history and SHALL remove it from the history stack.

### REQ-RND-004 — Back button visibility
WHEN the navigation history has only one entry, THEN the system SHALL NOT show the back button.

### REQ-RND-005 — Card shell style
WHEN any card is rendered, THEN the system SHALL apply a white background, a 2 px solid black border, and a 3 px hard drop shadow with no blur, as specified in `retro-style.md`.

### REQ-RND-006 — Card title style
WHEN any card is rendered, THEN the system SHALL display the card's `title` in the Silkscreen pixel font (`font-pixel` class).

### REQ-RND-007 — Tap target size
WHEN any interactive component is rendered, THEN the system SHALL ensure the tap target is at least 44 px tall.

### REQ-RND-008 — Body text size
WHEN any `text` component is rendered, THEN the system SHALL render the text at a minimum of 16 px.

### REQ-RND-009 — Card transition
WHEN navigation moves between cards, THEN the system SHALL apply a wipe or dissolve transition of 150–250 ms duration.

### REQ-RND-010 — Reduced motion
WHEN the user's system preference is `prefers-reduced-motion: reduce`, THEN the system SHALL skip the card transition animation entirely.

### REQ-RND-011 — Color palette
WHEN any card or component is rendered, THEN the system SHALL use only `#000` and `#fff`; no other colors SHALL appear.

### REQ-RND-012 — Button invert on press
WHEN a button is pressed, THEN the system SHALL briefly invert its colors (black background, white text).

### REQ-RND-013 — Component crash safety
WHEN any component receives a valid prop set with empty or missing optional data, THEN the system SHALL render without throwing.

### REQ-RND-014 — Non-goto actions stubbed
WHEN a button action type other than `goto` is executed, THEN the system SHALL log a warning and SHALL NOT throw.

---

### REQ-TST-001 — Render safety property
FOR any `Stack` value that passes `StackSchema.parse()`, WHEN `renderToStaticMarkup(<CardRenderer card={c} … />)` is called for each card `c` in that stack, THEN the system SHALL NOT throw.

### REQ-TST-002 — Valid-expression property
FOR any expression string produced by the `validExprArbitrary`, WHEN `evalFormula(expr, ctx)` is called with a compatible context, THEN the system SHALL NOT throw.

### REQ-TST-003 — Invalid-expression property
FOR any expression string produced by the `invalidExprArbitrary`, WHEN `parseFormula(expr)` is called, THEN the system SHALL throw `FormulaError` and nothing else.

### REQ-TST-004 — Valid expression arbitrary construction
WHEN `validExprArbitrary` is built, the system SHALL generate expression strings by constructing random ASTs and printing them back to text, NOT by filtering `fc.string()`.

### REQ-TST-005 — Invalid expression arbitrary construction
WHEN `invalidExprArbitrary` is built, the system SHALL generate strings that are structurally invalid (empty, unknown identifiers, unbalanced parentheses, strings exceeding 500 characters).

---

## Non-functional requirements

### REQ-NFR-001 — No banned patterns in engine and schema
The files under `src/engine/` and `src/schema/` SHALL contain no use of `eval`, `new Function`, `innerHTML` with stack content, or `dangerouslySetInnerHTML`.

### REQ-NFR-002 — TypeScript strict mode
All source files SHALL compile under `strict: true` with no `any` unless accompanied by an explanatory comment.

### REQ-NFR-003 — Money as integer minor units
All `money` field values SHALL be stored and computed as integer minor units (paise, cents). Floating-point arithmetic SHALL NOT be used for money.

### REQ-NFR-004 — Pure schema and formula functions
Functions in `src/schema/` and `src/engine/formula/` SHALL be pure (no side effects, no global state) so they are straightforward to property-test.
