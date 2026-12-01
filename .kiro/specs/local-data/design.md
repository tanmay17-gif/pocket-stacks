# Design: local-data

## Overview

The local-data layer gives Pocket Stacks persistent, fully offline storage. It sits between the card engine (stack schema, formula evaluator, component renderer) and the user, managing six IndexedDB tables through Dexie v4 and wiring every write action from the card engine to those tables.

The layer is organised into five concerns:

1. **Database** (`src/data/db.ts`) — Dexie instance, row interfaces, Zod row schemas, Patch type.
2. **Repositories** (`src/data/repositories/`) — one file per table, pure async functions that accept a Dexie table or db instance as first parameter.
3. **Action handlers** (`src/data/actionHandlers.ts`) — wire `save`, `update`, `delete`, `set` card-engine actions to repositories.
4. **Question runner** (`src/data/questionRunner.ts`) — evaluates saved questions entirely in-process with no network call.
5. **Build mode / version history / backup-restore / PWA** — UI and service modules covering the remaining requirements.

All files under `src/data/` compile under TypeScript `strict: true`. No `eval`, `new Function`, `innerHTML` with database content, or `dangerouslySetInnerHTML` anywhere in this spec (REQ-9.1).

```
src/
  data/
    db.ts
    backup.ts
    questionRunner.ts
    actionHandlers.ts
    versionHistory.ts
    storage.ts
    data.test.ts
    repositories/
      stacksRepo.ts
      stackVersionsRepo.ts
      recordsRepo.ts
      billsRepo.ts
      importsRepo.ts
      settingsRepo.ts
  ui/
    BuildMode.tsx
    EditSheet.tsx
    VersionHistorySheet.tsx
    OfflineBadge.tsx
```

---

## Architecture

```mermaid
flowchart TD
    A[Card Engine\nsrc/engine] -->|ButtonAction| B[actionHandlers.ts]
    B --> C[repositories/]
    C --> D[(Dexie / IndexedDB)]

    E[UI Shell\nsrc/ui] -->|long-press| F[BuildMode.tsx / EditSheet.tsx]
    F -->|Patch + inversePatch| G[versionHistory.ts]
    G --> C

    H[Backup / Restore UI] --> I[backup.ts]
    I --> C

    J[questionRunner.ts] --> C
    E -->|saved question| J

    K[storage.ts] -->|persist + online/offline| E
```

The card engine remains unaware of IndexedDB. It calls `runActions` from `src/engine/actions.ts`, which dispatches the four wired action types (`save`, `update`, `delete`, `set`) to the handlers in `actionHandlers.ts`. All other action types remain stubs in `actions.ts`. Repositories accept a Dexie table or db instance as their first parameter so they can be called in Vitest tests that use `fake-indexeddb` without a running browser (REQ-9.5).

---

## Components and Interfaces

### DS-DB — Dexie database (`src/data/db.ts`)

**Patch discriminated union** (matches the operations listed in `stack-schema.md`):

```ts
export type Patch =
  | { type: 'addField';       collectionName: string; field: Field }
  | { type: 'removeField';    collectionName: string; fieldName: string }
  | { type: 'renameCard';     cardId: string; newTitle: string; oldTitle: string }
  | { type: 'addComponent';   cardId: string; component: Component }
  | { type: 'updateComponent';cardId: string; componentIndex: number; component: Component; previous: Component }
  | { type: 'setFormula';     collectionName: string; fieldName: string; expr: string; previousExpr: string }
  | { type: 'addQuestion';    question: Question }
  | { type: 'removeQuestion'; questionId: string; question: Question }
```

Each arm carries both the forward data and whatever the inverse needs (e.g. `renameCard` stores `oldTitle`; `updateComponent` stores `previous`) so that an `inversePatch` can be derived without a separate database read (REQ-5.1).

**Row interfaces:**

```ts
export interface StackRow {
  id:        string            // nanoid
  name:      string
  stack:     Stack             // validated Stack object
  createdAt: string            // ISO 8601
}

export interface StackVersionRow {
  id:           string
  stackId:      string
  patch:        Patch
  inversePatch: Patch
  createdAt:    string
}

export interface RecordRow {
  id:             string
  stackId:        string
  collectionName: string
  data:           Record<string, unknown>
  createdAt:      string
}

export interface BillRow {
  id:        string
  stackId:   string
  data:      Record<string, unknown>
  createdAt: string
}

export interface ImportRow {
  id:         string
  stackId:    string
  orderCode:  string
  data:       Record<string, unknown>
  createdAt:  string
}

export interface SettingRow {
  key:   string
  value: string
}
```

**Dexie version 1 schema string** (REQ-1.1–1.9):

```ts
export class PocketStacksDB extends Dexie {
  stacks!:        Dexie.Table<StackRow, string>
  stackVersions!: Dexie.Table<StackVersionRow, string>
  records!:       Dexie.Table<RecordRow, string>
  bills!:         Dexie.Table<BillRow, string>
  imports!:       Dexie.Table<ImportRow, string>
  settings!:      Dexie.Table<SettingRow, string>

  constructor() {
    super('PocketStacksDB')
    this.version(1).stores({
      stacks:        '&id, name',
      stackVersions: '++id, stackId',
      records:       '++id, stackId, collectionName, [stackId+collectionName]',
      bills:         '++id, stackId',
      imports:       '++id, stackId',
      settings:      '&key',
    })
  }
}
```

The compound index `[stackId+collectionName]` on `records` ensures queries for all records in a given stack-collection pair do not perform a full-table scan (REQ-1.7). `stackVersions` is indexed on `stackId` (REQ-1.8). `bills` and `imports` are indexed on `stackId` (REQ-1.9).

**Zod row schemas** (used by backup/restore validation, REQ-6.4):

```ts
export const StackRowSchema:        z.ZodType<StackRow>
export const StackVersionRowSchema: z.ZodType<StackVersionRow>
export const RecordRowSchema:       z.ZodType<RecordRow>
export const BillRowSchema:         z.ZodType<BillRow>
export const ImportRowSchema:       z.ZodType<ImportRow>
export const SettingRowSchema:      z.ZodType<SettingRow>
```

Future schema changes bump the Dexie version number and add a migration callback before any read or write (REQ-1.10).

---

### DS-REPO — Repositories (`src/data/repositories/`)

Each file exports pure async functions. The first parameter is always a Dexie table or the `PocketStacksDB` instance, enabling tests to substitute `fake-indexeddb` without a browser (REQ-9.5).

**`stacksRepo.ts`**

```ts
export async function getStack(
  id: string,
  db: PocketStacksDB,
): Promise<StackRow | undefined>

export async function listStacks(
  db: PocketStacksDB,
): Promise<StackRow[]>

export async function saveStack(
  row: StackRow,
  db: PocketStacksDB,
): Promise<void>

export async function deleteStack(
  id: string,
  db: PocketStacksDB,
): Promise<void>
```

**`stackVersionsRepo.ts`**

```ts
export async function addVersion(
  row: Omit<StackVersionRow, 'id'>,
  db: PocketStacksDB,
): Promise<string>                   // returns generated id

export async function getVersionsForStack(
  stackId: string,
  db: PocketStacksDB,
): Promise<StackVersionRow[]>        // ordered by createdAt desc

export async function getLatestVersion(
  stackId: string,
  db: PocketStacksDB,
): Promise<StackVersionRow | undefined>

export async function deleteVersion(
  id: string,
  db: PocketStacksDB,
): Promise<void>
```

**`recordsRepo.ts`**

```ts
export async function insertRecord(
  row: Omit<RecordRow, 'id'>,
  db: PocketStacksDB,
): Promise<string>

export async function updateRecord(
  id: string,
  data: Record<string, unknown>,
  db: PocketStacksDB,
): Promise<void>

export async function deleteRecord(
  id: string,
  db: PocketStacksDB,
): Promise<void>

export async function listRecords(
  stackId: string,
  collectionName: string,
  db: PocketStacksDB,
): Promise<RecordRow[]>              // uses [stackId+collectionName] compound index
```

**`billsRepo.ts`**

```ts
export async function insertBill(
  row: Omit<BillRow, 'id'>,
  db: PocketStacksDB,
): Promise<string>

export async function listBills(
  stackId: string,
  db: PocketStacksDB,
): Promise<BillRow[]>

export async function deleteBill(
  id: string,
  db: PocketStacksDB,
): Promise<void>
```

**`importsRepo.ts`**

```ts
export async function insertImport(
  row: Omit<ImportRow, 'id'>,
  db: PocketStacksDB,
): Promise<string>

export async function listImports(
  stackId: string,
  db: PocketStacksDB,
): Promise<ImportRow[]>
```

**`settingsRepo.ts`**

```ts
export async function getSetting(
  key: string,
  db: PocketStacksDB,
): Promise<string | undefined>

export async function setSetting(
  key: string,
  value: string,
  db: PocketStacksDB,
): Promise<void>
```

---

### DS-ACT — Action handlers (`src/data/actionHandlers.ts`)

**Security note**: No `eval`, `new Function`, `innerHTML` with record data, or `dangerouslySetInnerHTML` in this file or any file it imports (REQ-9.1). All record data is treated as plain objects passed through Dexie; it is never interpolated into HTML or executed as code.

**Extended ActionContext:**

```ts
// Extends the ActionContext from src/engine/actions.ts
export interface DataActionContext extends ActionContext {
  db:      PocketStacksDB
  stackId: string
}
```

**Handler signatures:**

```ts
export async function handleSave(
  action:  Extract<ButtonAction, { type: 'save' }>,
  record:  Record<string, unknown>,
  stackId: string,
  db:      PocketStacksDB,
): Promise<void>
// Validates action.collection exists in the stack schema (logs warning + returns early if not, REQ-2.5).
// Coerces any money field values to integers before writing (REQ-2.9, REQ-9.4).
// Calls insertRecord with { stackId, collectionName: action.collection, data: record, createdAt }.
// On IndexedDB write failure: surfaces error to caller, leaves data unchanged (REQ-2.8).

export async function handleUpdate(
  action:  Extract<ButtonAction, { type: 'update' }>,
  record:  Record<string, unknown>,
  stackId: string,
  db:      PocketStacksDB,
): Promise<void>
// Checks the target row exists; logs warning + returns early if not (REQ-2.6).
// Coerces money values to integers (REQ-2.9, REQ-9.4).
// Calls updateRecord(action.id, record, db).
// On write failure: surfaces error, leaves data unchanged (REQ-2.8).

export async function handleDelete(
  action:  Extract<ButtonAction, { type: 'delete' }>,
  stackId: string,
  db:      PocketStacksDB,
): Promise<void>
// Checks the target row exists; logs warning + no-op if not (REQ-2.7).
// Calls deleteRecord(action.id, db).
// On write failure: surfaces error, leaves data unchanged (REQ-2.8).

export function handleSet(
  action: Extract<ButtonAction, { type: 'set' }>,
  record: Record<string, unknown>,
): Record<string, unknown>
// Pure function. Returns a new object spread from record with action.field set to action.value.
// Does NOT write to the database (REQ-2.4).
// Does NOT mutate the original record object.
```

**Dispatch in `src/engine/actions.ts`:**

`runActions` iterates over `actions: ButtonAction[]`. For each action, it switches on `action.type`. For `'save'`, `'update'`, `'delete'`: it `await`s the matching handler, passing the extended context. For `'set'`: it calls `handleSet` and replaces `ctx.record` with the returned object. All other types remain stubs (`console.warn`). Errors from async handlers are caught per-action and surfaced via a UI toast without halting the remaining actions in the list.

---

### DS-QRY — Question runner (`src/data/questionRunner.ts`)

```ts
export interface QueryResult {
  rows:  RecordRow[]
  total: number | string | null
}

export async function runQuestion(
  question: Question,
  stackId:  string,
  db:       PocketStacksDB,
): Promise<QueryResult>
```

**Algorithm** (REQ-3.1–3.7, REQ-3.6):

1. `const allRows = await listRecords(stackId, question.from, db)` — loads the full collection into memory.
2. **Filter**: if `question.where` is set, for each row build a `Context` from `row.data` and call `evalFormula(question.where, ctx)`. Keep the row if the result is non-zero. If `evalFormula` throws `FormulaError`, exclude that row and log a warning (REQ-3.7). Zero network calls at any step (REQ-3.6, REQ-9.6).
3. **Sort**: if `question.sort` is set, sort `filteredRows` by `sort.field` using the `dir` comparator (`'asc'` or `'desc'`). String fields sort lexicographically; number and money fields sort numerically.
4. **Total**: if `question.total` is set, build a `Context` with `ctx.records` = all filtered rows' `data` objects and call `evalFormula(question.total, ctx)`. If `evalFormula` throws `FormulaError`, set `total = null` and log a warning (REQ-3.7).
5. If neither `where`, `sort`, nor `total` is present, return all rows in insertion order (REQ-3.5).
6. Return `{ rows: filteredRows, total }`.

The `Context` built from a `RecordRow` maps `row.data` directly to `ctx.fields`; `ctx.records` is the array of all same-collection rows' `data` objects; `ctx.now` is `new Date()`.

---

### DS-BUILD — Build mode (`src/ui/BuildMode.tsx` and `src/ui/EditSheet.tsx`)

**`useLongPress` hook** (REQ-4.1, REQ-4.2):

```ts
export function useLongPress(
  onLongPress: () => void,
  threshold = 500,
): {
  onPointerDown: React.PointerEventHandler
  onPointerMove: React.PointerEventHandler
  onPointerUp:   React.PointerEventHandler
  onPointerCancel: React.PointerEventHandler
}
```

Logic:
- `onPointerDown`: record `startX`, `startY`, start a `setTimeout(onLongPress, threshold)`. Store the timer ref.
- `onPointerMove`: if distance from `(startX, startY)` exceeds 8 px, cancel the timer (REQ-4.1 — "without moving more than 8px").
- `onPointerUp` / `onPointerCancel`: cancel the timer. If `pointerUp` fires before the timeout, the tap executes the component's normal behaviour (REQ-4.2).
- On timeout: call `onLongPress()`, call `event.preventDefault()` to suppress the synthetic click.

**`ComponentWrapper`** (in `BuildMode.tsx`):

```tsx
export function ComponentWrapper({
  children,
  component,
  onEdit,
}: {
  children:  React.ReactNode
  component: Component
  onEdit:    () => void
})
```

- Applies `useLongPress(onEdit)` to the wrapper `<div>`.
- In build mode (when `onEdit` is active), renders a `1px dashed #000` outline with `2px offset` around the wrapped component as a visual affordance — but passes all props through unchanged so the component still renders normally.
- The long-press invokes `onEdit`; a short tap lets pointer events propagate to the wrapped component.

**`EditSheet`** (REQ-4.3–4.10):

```tsx
export function EditSheet({
  component:  Component,
  stack:      Stack,
  db:         PocketStacksDB,
  stackId:    string,
  onConfirm:  (patch: Patch) => void,
  onDismiss:  () => void,
})
```

Rendering:
- Modal overlay uses `.dither` CSS class from `theme.css` as the backdrop (REQ-4.7 — retro dither pattern).
- Sheet container: `background: #fff; border: 2px solid #000; box-shadow: 3px 3px 0 #000; border-radius: 0` (REQ-4.7).
- Header: component type name rendered with `className="font-pixel"` (REQ-4.7).
- Each editable property is a labelled `<input>` or `<select>` matching its field type from the card-engine spec, with `minHeight: 44px` (REQ-4.8).
- Scroll lock: sets `document.body.style.overflow = 'hidden'` on mount, restores on unmount (REQ-4.10).

Confirm flow:
1. Validate the edited component with the per-component Zod arm from `StackSchema`.
2. Construct the `Patch` (`updateComponent` arm) with the old component in `previous`.
3. Call `applyPatch(stackId, patch, inversePatch, db)` from `DS-HIST`.
4. Call `onConfirm(patch)`.

Dismiss flow: call `onDismiss()` with no state change (REQ-4.6).

One-time hint (REQ-4.9):
```ts
const seen = await getSetting('buildModeHintSeen', db)
if (!seen) {
  // show hint banner once
  await setSetting('buildModeHintSeen', '1', db)
}
```

---

### DS-HIST — Version history (`src/data/versionHistory.ts` and `src/ui/VersionHistorySheet.tsx`)

**`applyPatch`** (REQ-5.1, REQ-5.6):

```ts
export async function applyPatch(
  stackId:      string,
  patch:        Patch,
  inversePatch: Patch,
  db:           PocketStacksDB,
): Promise<void>
```

Steps:
1. `getStack(stackId, db)` — throws if not found.
2. Apply `patch` to a deep copy of `row.stack` using a pure `applyPatchToStack(stack, patch): Stack` function.
3. `StackSchema.parse(copy)` — if this throws `ZodError`, abort the entire operation and re-throw; the existing `stacks` row is never touched (REQ-5.6).
4. `db.transaction('rw', [db.stacks, db.stackVersions], async () => { await saveStack(...); await addVersion(...) })` — both writes happen atomically (REQ-5.1).

**`undoLastPatch`** (REQ-5.2, REQ-5.3):

```ts
export async function undoLastPatch(
  stackId: string,
  db:      PocketStacksDB,
): Promise<void>
```

Steps:
1. `getLatestVersion(stackId, db)` — if `undefined`, return early (no-op, REQ-5.3).
2. `applyPatchToStack(stack, version.inversePatch)` on a deep copy.
3. `StackSchema.parse(copy)`.
4. `db.transaction('rw', [...], async () => { await saveStack(...); await deleteVersion(version.id, db) })`.

**`restoreToVersion`** (REQ-5.5):

```ts
export async function restoreToVersion(
  stackId:         string,
  targetVersionId: string,
  db:              PocketStacksDB,
): Promise<void>
```

Steps:
1. `getVersionsForStack(stackId, db)` — ordered newest first.
2. Collect all versions with `createdAt` newer than the target version row.
3. For each, `applyPatchToStack(stack, version.inversePatch)` in sequence.
4. `StackSchema.parse(finalCopy)`.
5. `db.transaction('rw', [...], async () => { saveStack + bulk deleteVersion for applied rows })`.

**`VersionHistorySheet`** (REQ-5.4):

```tsx
export function VersionHistorySheet({
  stackId:   string,
  db:        PocketStacksDB,
  onClose:   () => void,
})
```

- Lists all `stackVersions` rows for the stack, newest first. Each row shows `createdAt` timestamp and `patch.type`.
- Tapping a row calls `restoreToVersion`.
- An "Undo" button at the top calls `undoLastPatch`.
- Rendered as a bottom sheet with a 3px top border (`border-top: 3px solid #000`).
- Sheet disappears on `onClose`.

---

### DS-BCK — Backup and restore (`src/data/backup.ts`)

**Security note**: No `eval`, `new Function`, `innerHTML` with backup content, or `dangerouslySetInnerHTML` in `backup.ts` or any file it imports (REQ-9.1). Backup content is treated as opaque JSON and validated with Zod before any row is written.

**`BackupFile` interface and schema** (REQ-6.1–6.3, REQ-6.9):

```ts
export interface BackupFile {
  backupVersion: 1
  createdAt:     string          // ISO 8601
  stacks:        StackRow[]
  stackVersions: StackVersionRow[]
  records:       RecordRow[]
  bills:         BillRow[]
  imports:       ImportRow[]
  settings:      SettingRow[]
}

export const BackupFileSchema: z.ZodType<BackupFile> = z.object({
  backupVersion: z.literal(1),
  createdAt:     z.string(),
  stacks:        z.array(StackRowSchema),
  stackVersions: z.array(StackVersionRowSchema),
  records:       z.array(RecordRowSchema),
  bills:         z.array(BillRowSchema),
  imports:       z.array(ImportRowSchema),
  settings:      z.array(SettingRowSchema),
})
```

**`exportBackup`** (REQ-6.1–6.3, REQ-6.9):

```ts
export async function exportBackup(db: PocketStacksDB): Promise<void>
```

Steps:
1. Read all rows from all 6 tables in parallel.
2. Assemble a `BackupFile` with `backupVersion: 1` and `createdAt: new Date().toISOString()`. All `money` field values are stored as integers in `data` (REQ-6.9) — the integer constraint is enforced at write time by `handleSave`/`handleUpdate`, so no transformation is needed here.
3. `JSON.stringify(backupFile)` → `new Blob([json], { type: 'application/json' })`.
4. `URL.createObjectURL(blob)` → programmatic `<a download="pocket-stacks-YYYY-MM-DD.json">` click → `URL.revokeObjectURL` (REQ-6.3).
5. No `eval`, no `innerHTML` with backup content.

**`importBackup`** (REQ-6.4–6.8):

```ts
export async function importBackup(file: File, db: PocketStacksDB): Promise<void>
```

Steps:
1. `await file.text()` → `JSON.parse(text)`.
2. `BackupFileSchema.parse(parsed)` — if this throws `ZodError`, re-throw immediately; the database is not touched (REQ-6.4, REQ-6.5).
3. ```ts
   await db.transaction('rw', [db.stacks, db.stackVersions, db.records, db.bills, db.imports, db.settings], async () => {
     await Promise.all([db.stacks.clear(), db.stackVersions.clear(), ...])
     await Promise.all([db.stacks.bulkAdd(validated.stacks), ...])
   })
   ```
   The single Dexie transaction means any failure rolls back automatically (REQ-6.6, REQ-6.7).
4. `window.location.reload()` (REQ-6.8).

---

### DS-PWA — Persistent storage and offline (`src/data/storage.ts` and `src/ui/OfflineBadge.tsx`)

**`requestPersistentStorage`** (REQ-7.1, REQ-7.2):

```ts
export async function requestPersistentStorage(db: PocketStacksDB): Promise<void>
```

Steps:
1. `const granted = await navigator.storage?.persist() ?? false`.
2. `await setSetting('persistentStorage', granted ? 'granted' : 'denied', db)`.
3. If `!granted`: check `getSetting('persistNoticeShown', db)`; if absent, show a one-time notice to the user and `setSetting('persistNoticeShown', '1', db)`.

Called once from the app's root `useEffect` on first mount (REQ-7.1).

**`useOnlineStatus`** hook (REQ-7.4, REQ-7.5):

```ts
export function useOnlineStatus(): boolean
```

- Initialises state from `navigator.onLine`.
- Adds event listeners for `'online'` and `'offline'` on `window`; removes them on unmount.
- Returns current boolean online status.

**`OfflineBadge`** (REQ-7.4, REQ-7.5):

```tsx
export function OfflineBadge()
```

- Calls `useOnlineStatus()`. Renders nothing when online.
- When offline: a fixed-position bar at the top of the screen.
- Text: `"Offline: using works, AI editing paused."` (REQ-7.4 exact wording).
- Style: `position: fixed; top: 0; left: 0; right: 0; background: #000; color: #fff; font-family: var(--font-pixel); min-height: 44px; display: flex; align-items: center; padding: 0 16px; z-index: 9999`.

Offline capability (REQ-7.6, REQ-7.7): because all reads and writes go through Dexie (IndexedDB), the app allows viewing stacks, adding records, running saved questions, and undoing patches without restriction when offline. Any UI control that requires a network call (AI editing) checks `useOnlineStatus()` and renders as disabled with an explanation when offline.

PWA shell precaching (REQ-7.3): handled by the existing `vite-plugin-pwa` Workbox configuration in `vite.config.ts` with `globPatterns: ['**/*.{js,css,html,svg,woff,woff2}']`. No additional code needed in this spec.

---

## Data Models

### Database schema summary

| Table           | Primary key | Indexes                              | Zod schema              |
|-----------------|-------------|--------------------------------------|-------------------------|
| `stacks`        | `id`        | `name`                               | `StackRowSchema`        |
| `stackVersions` | auto `id`   | `stackId`                            | `StackVersionRowSchema` |
| `records`       | auto `id`   | `stackId`, `collectionName`, `[stackId+collectionName]` | `RecordRowSchema` |
| `bills`         | auto `id`   | `stackId`                            | `BillRowSchema`         |
| `imports`       | auto `id`   | `stackId`                            | `ImportRowSchema`       |
| `settings`      | `key`       | —                                    | `SettingRowSchema`      |

### Money invariant

All `money` field values are stored and read as integer minor units (paise, cents). The coercion happens in `handleSave` and `handleUpdate` before writing. It is repeated on restore validation — any `money` field containing a non-integer in a backup fails `RecordRowSchema` validation and blocks the restore (REQ-2.9, REQ-9.4).

### Reserved setting keys

| Key                   | Meaning                                               |
|-----------------------|-------------------------------------------------------|
| `persistentStorage`   | `'granted'` or `'denied'` from `navigator.storage.persist()` |
| `persistNoticeShown`  | `'1'` once the one-time notice has been shown         |
| `buildModeHintSeen`   | `'1'` once the long-press hint has been shown         |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Backup-restore identity

*For any* database state expressible by `dbStateArbitrary`, performing a backup and then immediately restoring from the resulting file SHALL produce a database state deeply equal to the original state.

**Validates: Requirements 8.1, 6.1, 6.2, 6.4, 6.6**

### Property 2: Patch undo is identity

*For any* valid stack and any valid patch+inversePatch pair applicable to that stack, applying the patch and then immediately applying the inverse patch SHALL produce a stack that is deeply equal to the original stack.

**Validates: Requirements 8.2, 5.1, 5.2**

### Property 3: Save then list round-trip

*For any* record data object and collection name, inserting the record via `handleSave` and then calling `listRecords` for the same stack and collection SHALL return a list that includes a row whose `data` is deeply equal to the original record data.

**Validates: Requirements 2.1**

### Property 4: Set is pure and non-mutating

*For any* record object, field name, and field value, `handleSet` SHALL return a new object with the named field set to the given value and SHALL NOT mutate the original record object.

**Validates: Requirements 2.4**

### Property 5: Question where filter soundness

*For any* array of record rows and any boolean formula expression, all rows returned by `runQuestion` with that `where` expression SHALL individually satisfy the formula (i.e. `evalFormula(where, rowCtx) !== 0`) and no row that satisfies the formula SHALL be absent from the result.

**Validates: Requirements 3.2**

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| `handleSave` / `handleUpdate` / `handleDelete` IndexedDB write fails | Catch the Dexie error, surface it to the UI via a thrown error or callback; leave existing data unchanged (REQ-2.8). |
| `handleSave` targeting a collection not in the stack schema | `console.warn`; return early without inserting (REQ-2.5). |
| `handleUpdate` targeting a non-existent record id | `console.warn`; return early (REQ-2.6). |
| `handleDelete` targeting a non-existent record id | `console.warn`; return early without throwing (REQ-2.7). |
| `evalFormula` throws `FormulaError` in `where` | Exclude the record from results; log warning (REQ-3.7). |
| `evalFormula` throws `FormulaError` in `total` | Set `total: null`; log warning (REQ-3.7). |
| `applyPatch` produces an invalid stack (Zod fail) | Abort; leave `stacks` row unchanged; re-throw validation error (REQ-5.6). |
| `undoLastPatch` with no versions | Return early; no throw (REQ-5.3). |
| `importBackup` with a row failing Zod | Re-throw `ZodError`; do not touch DB (REQ-6.4, REQ-6.5). |
| `importBackup` Dexie transaction fails | Dexie auto-rollback; DB not partially modified (REQ-6.7). |
| `navigator.storage.persist()` returns `false` | Show one-time notice via settings row; do not block use (REQ-7.2). |

All error messages are plain English sentences suitable for display in a toast or banner. No stack traces are shown to the user. Error details are logged to `console.error`.

---

## Testing Strategy

**Unit tests** cover specific examples and edge cases:

- DB initialisation creates all 6 tables with correct indexes.
- `handleSave` logs warning and does not insert when collection is absent from schema.
- `handleSet` returns a new object (reference inequality with the original).
- `undoLastPatch` is a no-op when there are no version rows.
- `applyPatch` aborts without touching the DB when `StackSchema.parse` fails.
- `importBackup` aborts and re-throws on the first row that fails Zod.
- `useLongPress` fires callback after exactly 500 ms and does not fire on `pointerup` before 500 ms (using Vitest fake timers).

**Property-based tests** (see DS-TST) verify universal invariants across generated inputs. `fake-indexeddb` provides an in-memory IDB implementation for Node/Vitest.

**Integration tests** cover:

- Full save → list → update → delete cycle with a real Dexie instance backed by `fake-indexeddb`.
- Backup export → import → reload cycle with a generated `BackupFile`.
- `restoreToVersion` applies exactly the right number of inverse patches.

---

### DS-TST — Property tests (`src/data/data.test.ts`)

**Dependency**: `fake-indexeddb` added to `devDependencies`. It provides an in-memory `IDBFactory` compatible with Dexie in Node/Vitest without jsdom (REQ-8.3).

**`dbStateArbitrary`** (REQ-8.3):

```ts
const recordRowArbitrary: fc.Arbitrary<Omit<RecordRow, 'id'>> = fc.record({
  stackId:        fc.string({ minLength: 1, maxLength: 20 }),
  collectionName: fc.string({ minLength: 1, maxLength: 20 }),
  data:           fc.dictionary(
                    fc.string({ minLength: 1, maxLength: 20 }),
                    fc.oneof(fc.string(), fc.integer()),
                  ),
  createdAt:      fc.date().map(d => d.toISOString()),
})

// dbStateArbitrary composes stackArbitrary from card-engine with record, bill, import, and settings rows
const dbStateArbitrary: fc.Arbitrary<BackupFile> = fc.record({
  backupVersion: fc.constant(1 as const),
  createdAt:     fc.date().map(d => d.toISOString()),
  stacks:        fc.array(stackArbitrary.map(stackToRow), { maxLength: 5 }),
  stackVersions: fc.array(stackVersionRowArbitrary, { maxLength: 20 }),
  records:       fc.array(recordRowArbitrary, { maxLength: 50 }),
  bills:         fc.array(billRowArbitrary, { maxLength: 10 }),
  imports:       fc.array(importRowArbitrary, { maxLength: 10 }),
  settings:      fc.array(settingRowArbitrary, { maxLength: 10 }),
})
```

`stackArbitrary` is imported from `src/engine/engine.test.ts` (defined in the card-engine spec). `stackToRow` wraps a `Stack` in a `StackRow` with a generated `id` and `createdAt`.

**Property 1 — backup-restore identity** (REQ-8.1, 50 runs):

```ts
fc.assert(
  fc.property(dbStateArbitrary, async backupFile => {
    const db = new PocketStacksDB()
    await importBackup(new File([JSON.stringify(backupFile)], 'test.json'), db)
    const exported = await captureExportBackup(db) // captures the Blob instead of downloading
    const parsed = BackupFileSchema.parse(JSON.parse(await exported.text()))
    expect(parsed).toEqual(backupFile)
  }),
  { numRuns: 50 }
)
```

**Property 2 — undo-after-patch identity** (REQ-8.2, 50 runs):

```ts
fc.assert(
  fc.property(fc.tuple(stackArbitrary, patchArbitrary), async ([stack, { patch, inversePatch }]) => {
    const db = new PocketStacksDB()
    const id = nanoid()
    await saveStack({ id, name: stack.name, stack, createdAt: new Date().toISOString() }, db)
    await applyPatch(id, patch, inversePatch, db)
    await undoLastPatch(id, db)
    const restored = await getStack(id, db)
    expect(restored?.stack).toEqual(stack)
  }),
  { numRuns: 50 }
)
```

`patchArbitrary` generates a `{ patch: Patch, inversePatch: Patch }` pair for each patch type, using values drawn from the same `stackArbitrary` context so the patch is applicable to the given stack.

Each property test references its design property via a comment tag:
```ts
// Feature: local-data, Property 2: Patch undo is identity
```

---

## File Map

```
src/
  data/
    db.ts                              ← PocketStacksDB, row interfaces, Zod row schemas, Patch type
    backup.ts                          ← BackupFile, BackupFileSchema, exportBackup, importBackup
    questionRunner.ts                  ← runQuestion, QueryResult
    actionHandlers.ts                  ← handleSave, handleUpdate, handleDelete, handleSet, DataActionContext
    versionHistory.ts                  ← applyPatch, undoLastPatch, restoreToVersion, applyPatchToStack
    storage.ts                         ← requestPersistentStorage, useOnlineStatus
    data.test.ts                       ← property tests (fake-indexeddb, fast-check)
    repositories/
      stacksRepo.ts                    ← getStack, listStacks, saveStack, deleteStack
      stackVersionsRepo.ts             ← addVersion, getVersionsForStack, getLatestVersion, deleteVersion
      recordsRepo.ts                   ← insertRecord, updateRecord, deleteRecord, listRecords
      billsRepo.ts                     ← insertBill, listBills, deleteBill
      importsRepo.ts                   ← insertImport, listImports
      settingsRepo.ts                  ← getSetting, setSetting
  ui/
    BuildMode.tsx                      ← useLongPress, ComponentWrapper
    EditSheet.tsx                      ← EditSheet modal component
    VersionHistorySheet.tsx            ← VersionHistorySheet bottom sheet
    OfflineBadge.tsx                   ← OfflineBadge fixed banner
```
