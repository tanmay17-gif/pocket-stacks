# Implementation Plan: local-data

## Overview

Implement the full local-data layer: Dexie database, six repositories, card-engine action handlers, question runner, version history, build-mode UI, backup/restore, persistent-storage integration, and property-based tests. All files under `src/data/` must compile under TypeScript `strict: true`. No `eval`, `new Function`, or `innerHTML` with database content anywhere in this spec. Each task builds on the previous, ending with the property tests wiring everything together.

## Tasks

- [ ] 1. Dexie database and row types
  - Define the `Patch` discriminated union covering all eight arms (`addField`, `removeField`, `renameCard`, `addComponent`, `updateComponent`, `setFormula`, `addQuestion`, `removeQuestion`), each carrying both forward data and the information needed to derive its inverse per DS-DB.
  - Define the six row interfaces (`StackRow`, `StackVersionRow`, `RecordRow`, `BillRow`, `ImportRow`, `SettingRow`) per DS-DB.
  - Implement `PocketStacksDB extends Dexie` with version-1 schema string: `stacks` on `&id`; `stackVersions` on `++id` with `stackId` index; `records` on `++id` with `stackId`, `collectionName`, and compound `[stackId+collectionName]` indexes; `bills` and `imports` on `++id` with `stackId` index; `settings` on `&key` per DS-DB.
  - Export a singleton `db` instance of `PocketStacksDB`.
  - Implement and export Zod row schemas (`StackRowSchema`, `StackVersionRowSchema`, `RecordRowSchema`, `BillRowSchema`, `ImportRowSchema`, `SettingRowSchema`) typed as `z.ZodType<T>` for backup/restore validation per DS-DB.
  - Add a comment noting that future schema changes must bump the Dexie version number and add a migration callback before any read or write (REQ-1.10).
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 9.3_

- [ ] 2. Repository layer
  - [ ] 2.1 Implement `stacksRepo.ts` with `getStack`, `listStacks`, `saveStack`, `deleteStack`; each accepts `PocketStacksDB` as first parameter so tests can inject `fake-indexeddb` per DS-REPO.
    - _Requirements: 9.5_
  - [ ] 2.2 Implement `stackVersionsRepo.ts` with `addVersion` (returns generated id), `getVersionsForStack` (ordered `createdAt` desc), `getLatestVersion`, and `deleteVersion` per DS-REPO.
    - _Requirements: 1.8, 9.5_
  - [ ] 2.3 Implement `recordsRepo.ts` with `insertRecord`, `updateRecord`, `deleteRecord`, and `listRecords`; `listRecords` queries using the `[stackId+collectionName]` compound index per DS-REPO.
    - _Requirements: 1.7, 9.5_
  - [ ] 2.4 Implement `billsRepo.ts` with `insertBill`, `listBills`, and `deleteBill`; `importsRepo.ts` with `insertImport` and `listImports`; `settingsRepo.ts` with `getSetting` (returns `string | undefined`) and `setSetting` per DS-REPO.
    - _Requirements: 1.9, 9.5_

- [ ] 3. Action handlers
  - [ ] 3.1 Implement `DataActionContext` extending the card-engine `ActionContext` with `db: PocketStacksDB` and `stackId: string`; implement `handleSave` (validate collection exists, coerce money to integers, call `insertRecord`, surface write errors) per DS-ACT.
    - _Requirements: 2.1, 2.5, 2.8, 2.9, 9.1, 9.4_
  - [ ] 3.2 Implement `handleUpdate` (check row exists, coerce money, call `updateRecord`, surface errors) and `handleDelete` (check row exists, call `deleteRecord`, surface errors) per DS-ACT.
    - _Requirements: 2.2, 2.3, 2.6, 2.7, 2.8, 9.1_
  - [ ] 3.3 Implement `handleSet` as a pure function returning a new spread object with `action.field` updated; must not mutate the input object or write to the DB per DS-ACT.
    - _Requirements: 2.4_
  - [ ] 3.4 Modify `src/engine/actions.ts` to import and dispatch `save`, `update`, `delete`, `set` to the matching handlers from `actionHandlers.ts`; catch per-action errors and surface via toast without halting remaining actions per DS-ACT.
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [ ]* 3.5 Write unit tests for action handlers
    - Verify `handleSave` inserts a row; `handleUpdate` changes `data`; `handleDelete` removes it.
    - Verify `handleSave` with an unknown collection logs a warning and does not insert.
    - Verify `handleSet` returns a new object reference leaving the original unchanged.
    - _Requirements: 2.1, 2.5, 2.4_

- [ ] 4. Question runner
  - [ ] 4.1 Implement `runQuestion` and `QueryResult` per DS-QRY five-step algorithm: load records, filter with `evalFormula` (exclude on `FormulaError`), sort, aggregate total (null on `FormulaError`), passthrough when no clauses; zero network calls at any step.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 9.6_
  - [ ]* 4.2 Write unit tests for question runner
    - Verify a `where` expression returns only matching rows.
    - Verify a `total` expression returns the aggregated value.
    - Verify a `FormulaError` in `where` excludes the offending row without throwing.
    - _Requirements: 3.2, 3.4, 3.7_

- [ ] 5. Version history
  - [ ] 5.1 Implement the pure helper `applyPatchToStack(stack, patch): Stack` covering all eight patch arms; must deep-copy input and not mutate the original per DS-HIST.
    - _Requirements: 5.1, 5.2_
  - [ ] 5.2 Implement `applyPatch(stackId, patch, inversePatch, db)`: deep copy, apply patch, `StackSchema.parse` (abort and re-throw `ZodError` on failure), then write updated `stacks` row and new `stackVersions` row in a single Dexie `'rw'` transaction per DS-HIST.
    - _Requirements: 5.1, 5.6_
  - [ ] 5.3 Implement `undoLastPatch(stackId, db)`: get latest version (return early with no throw if none), apply `inversePatch` to a deep copy, `StackSchema.parse`, atomically save stack and delete the version row per DS-HIST.
    - _Requirements: 5.2, 5.3_
  - [ ] 5.4 Implement `restoreToVersion(stackId, targetVersionId, db)`: collect versions newer than target, apply their inverse patches in sequence, `StackSchema.parse`, atomically save and bulk-delete applied version rows per DS-HIST.
    - _Requirements: 5.5_
  - [ ] 5.5 Implement `VersionHistorySheet` per DS-HIST: lists `stackVersions` rows newest-first showing `createdAt` and `patch.type`; "Undo" button calls `undoLastPatch`; tapping a row calls `restoreToVersion`; bottom sheet with `border-top: 3px solid #000` and retro theme.
    - _Requirements: 5.4_
  - [ ]* 5.6 Write unit tests for version history
    - Verify `applyPatch` creates a `stackVersions` row with both patch and inversePatch.
    - Verify `undoLastPatch` restores the stack and removes the version row.
    - Verify `undoLastPatch` with no versions returns without throwing.
    - Verify `applyPatch` with a structurally invalid result throws `ZodError` and leaves both tables unchanged.
    - _Requirements: 5.1, 5.2, 5.3, 5.6_

- [ ] 6. Build mode
  - [ ] 6.1 Implement the `useLongPress` hook per DS-BUILD: start a 500 ms `setTimeout` on `onPointerDown`; cancel on `onPointerMove` if the pointer moved more than 8 px; cancel on `onPointerUp`/`onPointerCancel`; call `event.preventDefault()` on timeout.
    - _Requirements: 4.1, 4.2_
  - [ ] 6.2 Implement `ComponentWrapper` per DS-BUILD: attach `useLongPress(onEdit)` to the wrapper `<div>`; in build mode render a `1px dashed #000` outline with `2px offset`; pass all props through unchanged.
    - _Requirements: 4.1, 4.2_
  - [ ] 6.3 Implement `EditSheet` per DS-BUILD: modal overlay with `.dither` backdrop; sheet styled `border: 2px solid #000`, `box-shadow: 3px 3px 0 #000`, `border-radius: 0`; header in `font-pixel`; each editable property as labelled input/select with `minHeight: 44px`; scroll lock on mount/unmount.
    - _Requirements: 4.3, 4.4, 4.7, 4.8, 4.10_
  - [ ] 6.4 Wire the confirm and dismiss flows in `EditSheet`: confirm validates the edited component with `StackSchema`, constructs the `updateComponent` patch with `previous`, calls `applyPatch`, then calls `onConfirm`; dismiss calls `onDismiss` with no DB write per DS-BUILD.
    - _Requirements: 4.5, 4.6_
  - [ ] 6.5 Add one-time hint to `EditSheet`: on first Build Mode trigger check `getSetting('buildModeHintSeen', db)`; if absent show hint banner and call `setSetting('buildModeHintSeen', '1', db)` per DS-BUILD.
    - _Requirements: 4.9_
  - [ ]* 6.6 Write unit tests for build mode
    - Using Vitest fake timers, verify the `useLongPress` callback does not fire at 499 ms and fires at 501 ms.
    - Verify pointer movement > 8 px cancels the long-press callback.
    - Verify `EditSheet` confirm calls `applyPatch` and invokes `onConfirm`.
    - Verify `EditSheet` dismiss does not call `applyPatch`.
    - _Requirements: 4.1, 4.2, 4.5, 4.6_

- [ ] 7. Backup and restore
  - [ ] 7.1 Define `BackupFile` interface and `BackupFileSchema` per DS-BCK: `backupVersion: 1` literal, `createdAt` ISO string, one validated array per table using the corresponding Zod row schema.
    - _Requirements: 6.1, 6.2, 6.4_
  - [ ] 7.2 Implement `exportBackup(db)` per DS-BCK: read all six tables in parallel, assemble `BackupFile`, `JSON.stringify` to a `Blob`, trigger programmatic `<a download="pocket-stacks-YYYY-MM-DD.json">` click, revoke object URL; no `eval` or `innerHTML` with backup content.
    - _Requirements: 6.1, 6.2, 6.3, 6.9, 9.1_
  - [ ] 7.3 Implement `importBackup(file, db)` per DS-BCK: `file.text()` → `JSON.parse` → `BackupFileSchema.parse` (re-throw `ZodError` without touching DB on failure); inside a single Dexie `'rw'` transaction clear all six tables then `bulkAdd` validated rows; call `window.location.reload()` on success.
    - _Requirements: 6.4, 6.5, 6.6, 6.7, 6.8, 9.1, 9.2_
  - [ ]* 7.4 Write unit tests for backup and restore
    - Verify `exportBackup` produces a Blob whose parsed JSON satisfies `BackupFileSchema.parse`.
    - Verify `importBackup` with a valid file replaces all table contents and a subsequent `listStacks` returns the restored stacks.
    - Verify `importBackup` with an invalid file throws `ZodError` and does not modify any table.
    - Verify the download filename matches `pocket-stacks-YYYY-MM-DD.json`.
    - _Requirements: 6.1, 6.3, 6.4, 6.5_

- [ ] 8. Persistent storage and offline badge
  - [ ] 8.1 Implement `requestPersistentStorage(db)` per DS-PWA: call `navigator.storage?.persist() ?? false`; write result to settings under key `persistentStorage`; if `false` show a one-time notice and set `persistNoticeShown`.
    - _Requirements: 7.1, 7.2_
  - [ ] 8.2 Implement `useOnlineStatus()` hook per DS-PWA: initialise from `navigator.onLine`; add `'online'`/`'offline'` listeners on `window`; remove on unmount; return current boolean.
    - _Requirements: 7.4, 7.5_
  - [ ] 8.3 Implement `OfflineBadge` per DS-PWA: calls `useOnlineStatus()`; renders nothing when online; when offline renders a fixed-position top bar with text `"Offline: using works, AI editing paused."`, `background: #000`, `color: #fff`, `font-family: var(--font-pixel)`, `min-height: 44px`.
    - _Requirements: 7.4, 7.5_
  - [ ] 8.4 Modify `src/App.tsx` to mount `<OfflineBadge />` at the root level and call `requestPersistentStorage(db)` inside a `useEffect` that runs once on first mount; disable any AI-edit controls when `useOnlineStatus()` is `false` with an explanatory label.
    - _Requirements: 7.1, 7.6, 7.7_
  - [ ]* 8.5 Write unit tests for storage and offline badge
    - Verify `useOnlineStatus` returns `false` when `navigator.onLine` is `false` and a synthetic `'offline'` event fires.
    - Verify `OfflineBadge` renders the exact string `"Offline: using works, AI editing paused."` when offline and nothing when online.
    - Verify `requestPersistentStorage` writes `'granted'` or `'denied'` to the settings table.
    - _Requirements: 7.1, 7.4, 7.5_

- [ ] 9. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Property tests
  - [ ] 10.1 Add `fake-indexeddb` to `devDependencies` in `package.json` and configure it in `data.test.ts` to provide an in-memory `IDBFactory` for Dexie in Node/Vitest without jsdom per DS-TST.
    - _Requirements: 8.3_
  - [ ] 10.2 Build `dbStateArbitrary` per DS-TST: compose `stackArbitrary` (from `src/engine/engine.test.ts`) with `recordRowArbitrary`, `stackVersionRowArbitrary`, `billRowArbitrary`, `importRowArbitrary`, and `settingRowArbitrary` using `fc.record`; do not filter raw `fc.string()` output.
    - _Requirements: 8.3_
  - [ ]* 10.3 Write property test for backup-restore identity
    - **Property 1: Backup-restore identity**
    - **Validates: Requirements 8.1, 6.1, 6.2, 6.4, 6.6**
    - For any `BackupFile` from `dbStateArbitrary`, restore via `importBackup`, export via `captureExportBackup`, parse with `BackupFileSchema`, assert deep equality with the original; `numRuns: 50`; tag `// Feature: local-data, Property 1: Backup-restore identity`.
  - [ ]* 10.4 Write property test for undo-after-patch identity
    - **Property 2: Patch undo is identity**
    - **Validates: Requirements 8.2, 5.1, 5.2**
    - For any `(stack, { patch, inversePatch })` from `fc.tuple(stackArbitrary, patchArbitrary)`, save the stack, `applyPatch`, `undoLastPatch`, assert restored stack is deeply equal to original; `numRuns: 50`; tag `// Feature: local-data, Property 2: Patch undo is identity`.

- [ ] 11. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- All files under `src/data/` must compile under TypeScript `strict: true` with no unacknowledged `any` (REQ-9.3).
- Property tests require `fake-indexeddb` in `devDependencies` and no `jsdom` environment flag.
- Checkpoints 9 and 11 ensure incremental validation.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "2.4"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "4.1", "5.1", "7.1", "8.1", "8.2"] },
    { "id": 3, "tasks": ["3.4", "4.2", "5.2", "7.2", "8.3"] },
    { "id": 4, "tasks": ["3.5", "5.3", "7.3", "8.4"] },
    { "id": 5, "tasks": ["5.4", "7.4", "8.5"] },
    { "id": 6, "tasks": ["5.5"] },
    { "id": 7, "tasks": ["5.6", "6.1"] },
    { "id": 8, "tasks": ["6.2", "6.3"] },
    { "id": 9, "tasks": ["6.4", "6.5"] },
    { "id": 10, "tasks": ["6.6"] },
    { "id": 11, "tasks": ["9"] },
    { "id": 12, "tasks": ["10.1"] },
    { "id": 13, "tasks": ["10.2"] },
    { "id": 14, "tasks": ["10.3", "10.4"] },
    { "id": 15, "tasks": ["11"] }
  ]
}
```
