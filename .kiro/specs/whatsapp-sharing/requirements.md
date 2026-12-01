# Requirements Document

## Introduction

Pocket Stacks lets owners share their app stacks with others and lets customers submit orders directly through WhatsApp — all without the app ever sending a message on the user's behalf. Stack sharing encodes the full stack structure into a URL fragment using deflate compression and base64url encoding, then hands it to the Web Share API or a wa.me link. Order forms encode only the relevant catalog fields and the owner's contact number; customers fill in the form and tap Send Order to open WhatsApp with a pre-composed message they send themselves. Owners import orders by pasting an order-code that the app decodes and validates entirely offline before inserting into their local database.

---

## Glossary

- **Stack**: A validated JSON description of an app, defined by the card-engine spec.
- **Codec**: The deflate-raw + base64url encode/decode pair used throughout this feature.
- **Share Link**: A URL whose fragment (`#`) contains a Codec-encoded stack.
- **Order Form Link**: A URL whose fragment contains a Codec-encoded catalog (field definitions + owner phone number) for one collection.
- **Order Code**: A short alphanumeric string that is a Codec-encoded JSON representation of one customer's order data.
- **Viewer Mode**: An app state in which the stack structure is read-only and build mode is unavailable.
- **Catalog**: The field definitions of a single collection, extracted from a stack's `collections` map, with no record data.
- **Owner**: The Pocket Stacks user who creates and shares stacks or order form links.
- **Customer**: The recipient of an order form link who fills in and submits the form.
- **forkedFrom**: The `{ name, version }` field on a Stack that records the source stack a copy was derived from, as defined in the card-engine spec.
- **Imports Table**: The `imports` IndexedDB table managed by the local-data spec, storing received order codes.
- **Records Table**: The `records` IndexedDB table managed by the local-data spec, storing form data.

---

## Requirements

### Requirement 1: Deflate + Base64url Encoding

**User Story:** As a user, I want stacks and order data compressed and encoded into short URL-safe strings, so that sharing links and order codes fit in WhatsApp messages and URL fragments.

#### Acceptance Criteria

1. WHEN the Codec encodes a byte sequence, THE Codec SHALL compress the bytes using the browser's `CompressionStream` API with the `deflate-raw` algorithm before encoding.
2. WHEN the Codec encodes compressed bytes, THE Codec SHALL encode the result as a base64url string (URL-safe alphabet, no padding characters).
3. WHEN the Codec decodes a base64url string, THE Codec SHALL reverse base64url decoding and then decompress the result using `DecompressionStream` with the `deflate-raw` algorithm.
4. WHEN a base64url string presented to the Codec contains any character outside the base64url alphabet, THE Codec SHALL reject it and return a decode error without touching the database.
5. WHEN the Codec encodes a stack JSON string and the resulting base64url string exceeds 4000 characters, THE Codec SHALL signal an overflow condition instead of returning the encoded string.
6. FOR ALL valid byte sequences, encoding then decoding SHALL produce a byte sequence identical to the original input (round-trip identity).

---

### Requirement 2: Text-File Fallback for Large Stacks

**User Story:** As an owner with a large stack, I want a downloadable file offered when the share link is too long, so that I can still share any stack regardless of size.

#### Acceptance Criteria

1. WHEN the Codec signals an overflow condition during stack encoding, THE Sharing Feature SHALL offer the encoded stack as a downloadable `.txt` file instead of generating a URL fragment.
2. WHEN the Sharing Feature generates a downloadable file for a stack named `{name}` exported on `{date}`, THE Sharing Feature SHALL name the file `pocket-stacks-{name}-{date}.txt`.
3. WHEN the Sharing Feature creates the downloadable file, THE Sharing Feature SHALL use the same Codec-encoded content that would have appeared in a URL fragment.

---

### Requirement 3: Share Link Decoding on Open

**User Story:** As a recipient, I want the app to automatically detect and decode a share link when I open it, so that I see the shared stack immediately.

#### Acceptance Criteria

1. WHEN the app loads and the URL fragment is non-empty, THE Sharing Feature SHALL attempt to decode the fragment using the Codec.
2. WHEN decoding the URL fragment succeeds, THE Sharing Feature SHALL validate the decoded JSON against `StackSchema` before displaying any preview.
3. IF the URL fragment fails Codec decoding or `StackSchema` validation, THEN THE Sharing Feature SHALL display an error message and SHALL NOT modify the database.

---

### Requirement 4: Stack Preview Card

**User Story:** As a recipient, I want to preview a shared stack before adding it, so that I can decide whether to import it.

#### Acceptance Criteria

1. WHEN a share link is successfully decoded and validated, THE Sharing Feature SHALL display a preview card showing the stack name, the number of cards, and the names of all collections before any import action is taken.
2. WHEN the preview card is displayed, THE Sharing Feature SHALL show an "Add to my apps" button with a minimum tap-target height of 44 px.
3. WHILE the preview card is displayed, THE Sharing Feature SHALL NOT save any data to the database until the user taps "Add to my apps".

---

### Requirement 5: "Add to My Apps" Import

**User Story:** As a recipient, I want to add a shared stack to my app collection with one tap, so that I can start using the stack immediately.

#### Acceptance Criteria

1. WHEN the user taps "Add to my apps", THE Sharing Feature SHALL set `forkedFrom` on the imported stack to `{ name: originalStack.name, version: originalStack.version }` before saving.
2. WHEN the user taps "Add to my apps", THE Sharing Feature SHALL save the imported stack using the local-data layer's stack storage.
3. WHEN the user taps "Add to my apps", THE Sharing Feature SHALL NOT copy any collection records from the shared link into the database.

---

### Requirement 6: Web Share API and wa.me Fallback

**User Story:** As an owner, I want to share a stack link through WhatsApp or any other app, so that I can send it to anyone with minimal steps.

#### Acceptance Criteria

1. WHEN the owner initiates stack sharing and `navigator.share` is available, THE Sharing Feature SHALL call `navigator.share` with the share link URL.
2. WHEN `navigator.share` is unavailable or the device is a desktop, THE Sharing Feature SHALL construct a `wa.me/{phoneNumber}?text=...` link with the share link URL-encoded in the `text` parameter and open it.
3. WHEN the Sharing Feature constructs a wa.me link, THE Sharing Feature SHALL URL-encode the share link URL before placing it in the `text` parameter.
4. WHEN the owner initiates stack sharing via a wa.me link, THE Sharing Feature SHALL warn the owner that their phone number will be visible in the link before the link is generated.
5. THE Sharing Feature SHALL NEVER automatically send a WhatsApp message — the user SHALL always tap Send in the WhatsApp application.

---

### Requirement 7: Records Never Shared

**User Story:** As an owner, I want to be sure that my customer or stock records are never included in a shared link, so that my business data stays private.

#### Acceptance Criteria

1. THE Sharing Feature SHALL include only the stack structure (cards, components, collections field definitions, questions, and settings) in a share link.
2. THE Sharing Feature SHALL NOT include any record rows from the `records` table in a share link or downloadable file.

---

### Requirement 8: Order Form Link Generation

**User Story:** As an owner, I want to generate a link that opens an order form for my customers, so that they can send me orders through WhatsApp.

#### Acceptance Criteria

1. WHEN the owner generates an order form link for a collection, THE Order Form Feature SHALL encode only the catalog (the named collection's field definitions) and the owner's chosen contact number into the URL fragment using the Codec.
2. WHEN the Order Form Feature generates an order form link containing the owner's phone number, THE Order Form Feature SHALL warn the owner that their phone number will be visible before the link is generated.
3. THE Order Form Feature SHALL NOT include any record data in the order form link.

---

### Requirement 9: Viewer Mode

**User Story:** As a customer, I want to open an order form link in a simplified view that only lets me fill in and submit the form, so that I cannot accidentally modify the stack.

#### Acceptance Criteria

1. WHEN a customer opens an order form link, THE Order Form Feature SHALL display the form in Viewer Mode.
2. WHILE in Viewer Mode, THE Order Form Feature SHALL make the stack structure read-only and SHALL NOT expose build mode controls.
3. WHILE in Viewer Mode, THE Order Form Feature SHALL allow the customer to fill in the order form fields.

---

### Requirement 10: Send Order Button

**User Story:** As a customer, I want to tap a Send Order button that opens WhatsApp with my order pre-composed, so that sending is a single tap in WhatsApp.

#### Acceptance Criteria

1. WHEN the customer taps "Send Order", THE Order Form Feature SHALL compose a plain-text summary listing every filled order field on a separate line in a human-readable format.
2. WHEN the customer taps "Send Order", THE Order Form Feature SHALL append an order-code line to the summary containing a Codec-encoded, URL-safe representation of the order JSON.
3. WHEN the customer taps "Send Order", THE Order Form Feature SHALL ensure the composed message including the order-code line fits within WhatsApp's message length limit by truncating the order-code if necessary.
4. WHEN the customer taps "Send Order", THE Order Form Feature SHALL open a `wa.me/{ownerPhone}?text=...` link with the composed message URL-encoded in the `text` parameter.
5. THE Order Form Feature SHALL NEVER automatically send the WhatsApp message — the customer SHALL always tap Send in the WhatsApp application.

---

### Requirement 11: Order Code Import

**User Story:** As an owner, I want to import a customer order by pasting or scanning the order-code line, so that the order appears in my local records without any internet connection.

#### Acceptance Criteria

1. WHEN the owner provides an order-code string, THE Import Feature SHALL decode it using the Codec without making any network request.
2. WHEN the owner provides an order-code string, THE Import Feature SHALL validate the decoded JSON against the order Zod schema before writing to the database.
3. IF the order-code fails Codec decoding or Zod validation, THEN THE Import Feature SHALL display an error message and SHALL NOT write to the database.
4. WHEN the decoded order-code is valid, THE Import Feature SHALL check the `imports` table for an existing row with the same `stackId` and `orderCode` before inserting.
5. IF the `imports` table already contains a row with the same `stackId` and `orderCode`, THEN THE Import Feature SHALL display a duplicate-order warning and SHALL NOT insert the order again.
6. WHEN the decoded order-code is valid and not a duplicate, THE Import Feature SHALL check whether every money and number field value in the order matches the corresponding field definition in the catalog.
7. IF any field value in the order does not match the catalog's field definition, THEN THE Import Feature SHALL display a price-mismatch warning AND SHALL still allow the owner to complete the import.
8. WHEN the owner confirms import of a valid, non-duplicate order, THE Import Feature SHALL insert a new row into the `records` table for the relevant collection.
9. WHEN the owner confirms import of a valid, non-duplicate order, THE Import Feature SHALL insert a new row into the `imports` table recording the `stackId` and `orderCode`.

---

### Requirement 12: Offline Capability

**User Story:** As an owner or customer, I want all sharing, decoding, and importing to work without an internet connection, so that I can use these features anywhere.

#### Acceptance Criteria

1. THE Sharing Feature SHALL generate share links and order form links without making any network request.
2. THE Codec SHALL encode and decode data using only browser-native APIs (`CompressionStream`, `DecompressionStream`) without any network request.
3. THE Import Feature SHALL decode and validate order codes and write records to the database without any network request.
4. WHEN the device is offline and the user opens a share link, THE Sharing Feature SHALL decode the fragment and display the preview card using only locally cached assets.

---

### Requirement 13: Property Tests

**User Story:** As a developer, I want property-based tests for the Codec, so that encoding and decoding are verified correct across a wide range of inputs.

#### Acceptance Criteria

1. FOR ALL valid stack JSON strings up to 200 KB, encoding the string with the Codec and then decoding the result SHALL produce a string identical to the original input.
2. FOR ALL valid order JSON objects, encoding the object with the Codec and then decoding the result SHALL produce an object deeply equal to the original.
3. FOR ALL byte sequences that are NOT valid base64url strings, the Codec decoder SHALL reject the input and return a decode error.

---

### Requirement 14: Non-Functional Requirements

**User Story:** As a developer and owner, I want the sharing feature to meet security, type safety, and usability standards, so that the app remains safe and trustworthy.

#### Acceptance Criteria

1. THE Sharing Feature SHALL NOT use `eval`, `new Function`, `innerHTML` with encoded content, or `dangerouslySetInnerHTML` anywhere in this feature.
2. THE Sharing Feature SHALL validate all decoded content with Zod before any write to the database.
3. THE Sharing Feature SHALL be implemented in TypeScript with `strict: true` and zero `any` types unless each one is accompanied by a comment explaining the reason.
4. THE Sharing Feature SHALL NEVER send a WhatsApp message automatically — every wa.me link SHALL require the user to tap Send in WhatsApp.
5. WHEN any flow would expose the owner's phone number in a shareable link, THE Sharing Feature SHALL display a warning to the owner before the link is generated or opened for sharing.
6. THE Import Feature SHALL perform all decode, validate, and database-write operations offline, with no network calls required.
