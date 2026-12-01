# Requirements Document

## Introduction

The local-data layer gives Pocket Stacks persistent, fully offline storage. It manages six IndexedDB tables through Dexie v4 — stacks, stack versions, collection records, bills, order imports, and app settings — and wires every card-engine button action that writes data (`save`, `update`, `delete`, `set`) to those tables. Saved questions are executed locally by running `evalFormula` against in-memory records with no network call. A 500 ms long-press on any rendered component opens a retro-styled edit sheet so the user can change that component's properties without leaving the card; a single tap still runs the component normally. Every stack edit is stored as an immutable version row that carries both the forward patch and its exact inverse, enabling one-step Undo. The user can back up all six tables to a single JSON file and later restore from that file after Zod validation. On first run the app requests persistent storage permission, and the PWA shell is precached so the app opens reliably offline. This spec builds directly on top of the card-engine spec; it does not redefine any schema types defined there.

---

## Glossary

- **Stack**: a JSON app description validated by `StackSchema` from the card-engine spec.
- **Record**: a single data row stored in a named collection within a stack.
- **Patch**: an atomic change to a stack structure (e.g. `addField`, `renameCard`) as defined in `stack-schema.md`; each patch has an exact inverse.
- **Saved Question**: a query row (`{ id, label, from, where?, sort?, total? }`) stored inside a stack that is evaluated locally at runtime.
- **Build Mode**: the editing state entered when the user long-presses a rendered component for 500 ms.
- **Edit Sheet**: the modal overlay opened in Build Mode for editing a component's properties.
- **Backup File**: a single JSON file containing the serialised contents of all six database tables.
- **DB**: the Dexie IndexedDB database used by this feature.
- **System**: the local-data layer of Pocket Stacks (Dexie repositories, action handlers, Build Mode UI, version history, backup/restore, PWA integration).

---

## Requirements

### Requirement 1: Database Tables

**User Story:** As a developer, I want a well-defined IndexedDB schema, so that all parts of the app read and write data consistently.

#### Acceptance Criteria

1. WHEN the app initialises for the first time, THE System SHALL create a `stacks` table whose rows each store one stack's current JSON blob, a unique stack `id`, a `name` string, and a `createdAt` timestamp.
2. WHEN the app initialises for the first time, THE System SHALL create a `stackVersions` table whose rows each store a unique version `id`, the parent `stackId`, a serialised `patch` object, a serialised `inversePatch` object, and a `createdAt` timestamp.
3. WHEN the app initialises for the first time, THE System SHALL create a `records` table whose rows each store a unique record `id`, the owning `stackId`, the collection name as `collectionName`, a `data` object holding the field values, and a `createdAt` timestamp.
4. WHEN the app initialises for the first time, THE System SHALL create a `bills` table whose rows each store a unique bill `id`, the owning `stackId`, a `data` object, and a `createdAt` timestamp.
5. WHEN the app initialises for the first time, THE System SHALL create an `imports` table whose rows each store a unique import `id`, the owning `stackId`, an `orderCode` string, a `data` object, and a `createdAt` timestamp.
6. WHEN the app initialises for the first time, THE System SHALL create a `settings` table whose rows store one app-wide `key`–`value` pair per row, using `key` as the primary key.
7. THE System SHALL index the `records` table on both `stackId` and `collectionName` so that queries for all records in a given stack-collection pair do not perform a full-table scan.
8. THE System SHALL index the `stackVersions` table on `stackId` so that all versions for a given stack can be retrieved without a full-table scan.
9. THE System SHALL index the `bills` table on `stackId` and the `imports` table on `stackId`.
10. WHEN any DB table structure changes in a future release, THE System SHALL increment the Dexie database version number and provide a migration that runs before any read or write in the new version.

---

### Requirement 2: Record Actions

**User Story:** As a user, I want button actions in my stack to save, update, delete, and set data, so that my app can persist information across sessions.

#### Acceptance Criteria

1. WHEN a `save` button action fires, THE System SHALL insert a new row into the `records` table under the collection named in `action.collection`, storing the current card's field values as the `data` object.
2. WHEN an `update` button action fires, THE System SHALL locate the existing row in `records` whose `id` matches `action.id` and SHALL overwrite its `data` object with the current field values.
3. WHEN a `delete` button action fires, THE System SHALL remove the row in `records` whose `id` matches `action.id` and whose `collectionName` matches `action.collection`.
4. WHEN a `set` button action fires, THE System SHALL update the named field (`action.field`) in the in-memory record bound to the current card and SHALL NOT write to the database until a subsequent `save` or `update` action fires.
5. IF a `save` action targets a collection that does not exist in the stack's schema, THEN THE System SHALL log a warning and SHALL NOT insert the row.
6. IF an `update` action targets a record `id` that does not exist in the `records` table, THEN THE System SHALL log a warning and SHALL NOT create a new row.
7. IF a `delete` action targets a record `id` that does not exist in the `records` table, THEN THE System SHALL log a warning and SHALL NOT throw.
8. WHEN any record write to IndexedDB fails, THE System SHALL surface an error message to the user and SHALL leave the existing data unchanged.
9. WHEN any `money` field value is written to `records`, THE System SHALL store the value as an integer representing minor currency units and SHALL NOT store a floating-point value.

---

### Requirement 3: Saved Questions

**User Story:** As a user, I want saved questions like "Who owes me money?" to run instantly on my device, so that I get answers without an internet connection.

#### Acceptance Criteria

1. WHEN a saved question is evaluated, THE System SHALL load all `records` rows for the question's `stackId` and `from` collection from IndexedDB into memory before filtering.
2. WHEN a saved question includes a `where` expression, THE System SHALL pass that expression to `evalFormula` with each record's field values as the context and SHALL retain only records for which `evalFormula` returns a non-zero value.
3. WHEN a saved question includes a `sort` clause, THE System SHALL sort the retained records by `sort.field` in `sort.dir` order after filtering.
4. WHEN a saved question includes a `total` expression, THE System SHALL pass that expression to `evalFormula` with the full retained record set as `ctx.records` and SHALL return the resulting value alongside the filtered rows.
5. WHEN a saved question has no `where`, `sort`, or `total`, THE System SHALL return all records for the specified collection in insertion order.
6. THE System SHALL evaluate saved questions entirely in-process and SHALL make no network requests during evaluation.
7. IF `evalFormula` throws a `FormulaError` while evaluating a `where` or `total` expression, THEN THE System SHALL treat the affected record as excluded (for `where`) or return a `null` total (for `total`) and SHALL log the error.

---

### Requirement 4: Build Mode

**User Story:** As a developer, I want to long-press any component to open an edit sheet, so that I can change my app's layout without switching to a separate editor screen.

#### Acceptance Criteria

1. WHEN the user holds a pointer or touch down on any rendered component for 500 ms without releasing or moving more than 8 px, THE System SHALL enter Build Mode for that component.
2. WHEN the user taps a rendered component (contact duration under 500 ms), THE System SHALL execute the component's normal use-mode behaviour and SHALL NOT open the edit sheet.
3. WHEN Build Mode is entered, THE System SHALL open a modal Edit Sheet overlaying the current card.
4. WHEN the Edit Sheet is open, THE System SHALL display the component's editable properties as labelled input fields, using the same field types defined for components in the card-engine spec.
5. WHEN the user confirms changes in the Edit Sheet, THE System SHALL apply those changes as a patch to the stack (using the appropriate patch operation from `stack-schema.md`) and SHALL save a new `stackVersions` row.
6. WHEN the user dismisses the Edit Sheet without confirming, THE System SHALL discard all in-progress edits and SHALL leave the stack unchanged.
7. WHEN the Edit Sheet is open, THE System SHALL render it with a 2 px solid black border, a 3 px hard drop shadow with no blur, no border-radius on the sheet itself, and the component's name in the pixel font (`font-pixel`) as the sheet header.
8. WHEN the Edit Sheet is open, THE System SHALL render all input fields with a minimum height of 44 px.
9. WHEN Build Mode is first triggered on a device, THE System SHALL display a one-time hint explaining the long-press gesture.
10. WHEN the Edit Sheet is open, THE System SHALL prevent scroll events on the underlying card from propagating.

---

### Requirement 5: Version History and Undo

**User Story:** As a developer, I want every stack edit to be reversible, so that I can confidently experiment without fear of losing work.

#### Acceptance Criteria

1. WHEN a patch is applied to a stack, THE System SHALL write a new row to `stackVersions` containing the applied patch, its exact inverse patch, the `stackId`, and the `createdAt` timestamp before updating the `stacks` row.
2. WHEN the Undo action is triggered, THE System SHALL retrieve the most recent `stackVersions` row for the current stack, apply its `inversePatch` to the stack, update the `stacks` row, and delete the `stackVersions` row that was just reversed.
3. WHEN there are no `stackVersions` rows for the current stack, THE System SHALL disable the Undo action and SHALL NOT throw.
4. WHEN the version history list is displayed, THE System SHALL show all `stackVersions` rows for the current stack ordered from newest to oldest, displaying the `createdAt` timestamp for each.
5. WHEN the user selects a specific version from the version history list, THE System SHALL restore the stack to that version by applying all inverse patches from the current version back to the selected version in order.
6. WHEN a patch application fails Zod validation, THE System SHALL abort the write, leave the existing `stacks` row unchanged, and report the validation error to the user.

---

### Requirement 6: Backup and Restore

**User Story:** As a user, I want to back up all my data to a file and restore it later, so that I never lose my apps or records.

#### Acceptance Criteria

1. WHEN the user triggers a backup, THE System SHALL read all rows from the `stacks`, `stackVersions`, `records`, `bills`, `imports`, and `settings` tables and serialise them into a single JSON object.
2. WHEN the backup JSON object is assembled, THE System SHALL include a top-level `backupVersion` integer field and a `createdAt` ISO timestamp alongside the six table arrays.
3. WHEN the backup JSON object is ready, THE System SHALL offer it as a file download with a filename containing the word "pocket-stacks" and the current date in `YYYY-MM-DD` format.
4. WHEN the user uploads a backup file for restore, THE System SHALL parse the uploaded content as JSON and SHALL validate every row of every table against its corresponding Zod schema before modifying the database.
5. IF any row in the uploaded backup file fails Zod validation, THEN THE System SHALL abort the entire restore, leave the database unchanged, and display the validation errors to the user.
6. WHEN a backup file passes validation, THE System SHALL delete all existing rows in all six tables and then insert the validated rows from the backup in a single Dexie transaction.
7. IF the Dexie transaction in a restore operation fails, THEN THE System SHALL roll back the transaction and SHALL NOT leave the database in a partially restored state.
8. WHEN a restore completes successfully, THE System SHALL reload the app to reflect the restored data.
9. WHEN the user triggers a backup, THE System SHALL encode all `money` field values as integers in the backup JSON.

---

### Requirement 7: Persistent Storage and Offline

**User Story:** As a user, I want my data to stay safe even under storage pressure and for the app to open without an internet connection, so that I can rely on it every day.

#### Acceptance Criteria

1. WHEN the app is opened for the first time on a device, THE System SHALL call `navigator.storage.persist()` to request persistent storage permission.
2. WHEN `navigator.storage.persist()` returns `false`, THE System SHALL display a one-time notice informing the user that the browser may evict data under storage pressure.
3. THE System SHALL use `vite-plugin-pwa` with Workbox to precache the app shell (HTML, CSS, JS, fonts, icons) so that the app loads from cache when the device is offline.
4. WHEN `navigator.onLine` changes to `false`, THE System SHALL display an offline badge with the message "Offline: using works, AI editing paused."
5. WHEN `navigator.onLine` changes back to `true`, THE System SHALL hide the offline badge.
6. WHILE the device is offline, THE System SHALL allow the user to view stacks, add and edit records, run saved questions, and undo patches without restriction.
7. WHILE the device is offline, THE System SHALL disable any UI controls that require a network call and SHALL indicate to the user why they are disabled.

---

### Requirement 8: Property Tests

**User Story:** As a developer, I want automated property tests for backup/restore and undo, so that I can verify correctness across a wide range of data shapes.

#### Acceptance Criteria

1. FOR any database state generated by the `dbStateArbitrary`, WHEN a backup is performed and then immediately restored from the resulting file, THEN THE System SHALL produce a database state that is deeply equal to the original state.
2. FOR any stack and any single valid patch applicable to that stack, WHEN the patch is applied and then its inverse patch is applied, THEN THE System SHALL produce a stack that is deeply equal to the original stack.
3. WHEN `dbStateArbitrary` is built, THE System SHALL construct it by composing valid `Stack` values (from `stackArbitrary` defined in the card-engine spec), arrays of record objects, and arrays of `stackVersions` rows — not by filtering raw `fc.string()` output.
4. WHEN the backup-restore property test runs, THE System SHALL execute at least 50 iterations.
5. WHEN the undo-after-patch property test runs, THE System SHALL execute at least 50 iterations.

---

### Requirement 9: Non-Functional Requirements

**User Story:** As a developer, I want the data layer to be safe, correct, and testable, so that I can maintain and extend it with confidence.

#### Acceptance Criteria

1. THE System SHALL NOT use `eval`, `new Function`, `innerHTML` with any database content, or `dangerouslySetInnerHTML` in any file under `src/data/`.
2. WHEN any data arrives from outside the app (backup file upload, order import, AI patch), THE System SHALL validate it with the corresponding Zod schema before writing it to the database or applying it to a stack.
3. THE System SHALL compile all files under `src/data/` under TypeScript `strict: true` with no unacknowledged `any`.
4. WHEN any `money` value is read from or written to the database, THE System SHALL represent it as an integer minor-unit value and SHALL NOT perform floating-point arithmetic on it.
5. THE System SHALL implement all database read and write operations as pure repository functions that accept a Dexie table or transaction object as a parameter, so that they can be called in tests without a running browser.
6. THE System SHALL NOT make any network request from any file under `src/data/` during normal (non-AI) operation.
