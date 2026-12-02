# Requirements Document

## Introduction

The bills feature lets Pocket Stacks owners generate professional PDF bills on their device, share them via WhatsApp or a direct download, and send payment reminders — all without any network call during generation. It wires the existing `makePdf` ButtonAction stub to a bill module that assembles a bill from a linked record, assigns a unique bill number, renders a formatted PDF using jsPDF, drawing Latin text with the built-in Helvetica font and rendering Indian scripts and currency symbols such as the ₹ sign with the device's own fonts as high-resolution images, stores the bill locally, and composes a wa.me link the owner sends themselves. All monetary amounts are stored and computed as integer minor units; no floats are used anywhere in the pipeline.

## Glossary

- **Bill**: A document summarising a transaction for one customer, containing line items, amounts, and shop details.
- **BillData**: The structured object holding all bill fields in integer minor units, used for both PDF rendering and storage.
- **Bill_Number**: A human-readable unique identifier for a bill in the format `{DevicePrefix}-{SequentialCounter}` (e.g. `AB12-0001`).
- **Device_Prefix**: A 4-character alphanumeric string generated once per device and stored in settings under the key `billPrefix`.
- **Bill_Counter**: A sequential integer stored in settings under the key `billCounter`, incremented after each bill is generated.
- **Line_Item**: One row in a bill: description, quantity, unit price (integer minor units), and computed line total (integer minor units).
- **Text_Line**: A single string drawn at one position in the PDF, such as a header, a table cell, or a totals label or value.
- **Net_Total**: Gross total minus discount plus tax, expressed in integer minor units.
- **Balance_Due**: Net total minus paid amount, expressed in integer minor units.
- **Minor_Unit**: The smallest indivisible unit of a currency (e.g. paise for INR, cents for USD).
- **Bill_Template**: A named layout for PDF generation. Only `"default"` is supported in this spec.
- **Settings**: The `settings` object from the stack schema, supplying `shopName`, `currency`, `whatsapp`, and `billNote`.
- **System**: The Pocket Stacks application.

---

## Requirements

### Requirement 1: Bill Data Model

**User Story:** As a shop owner, I want every bill to carry all the financial details I need, so that the printed PDF and stored record are complete and correct.

#### Acceptance Criteria

1. THE System SHALL include the following fields in every BillData object: shop name, bill number, bill date, customer name, an ordered list of line items, discount (integer minor units), tax (integer minor units), gross total (integer minor units), net total (integer minor units), paid amount (integer minor units), balance due (integer minor units), bill note, and the originating record's id.
2. THE System SHALL derive shop name from `settings.shopName`.
3. THE System SHALL derive bill note from `settings.billNote`.
4. THE System SHALL derive customer name from the linked record's data.
5. THE System SHALL store every monetary amount in BillData as an integer number of minor units.
6. THE System SHALL compute gross total as the sum of all line item totals.
7. THE System SHALL compute each line item total as quantity multiplied by unit price, both expressed as integers, with the result in integer minor units.
8. THE System SHALL compute net total as gross total minus discount plus tax.
9. THE System SHALL compute balance due as net total minus paid amount.
10. WHEN net total is less than zero, THE System SHALL treat net total as zero when computing balance due.

---

### Requirement 2: Bill Number

**User Story:** As a shop owner, I want each bill to have a unique, readable number, so that I can refer to it in conversations with customers.

#### Acceptance Criteria

1. WHEN the Device_Prefix has not yet been generated for this device, THE System SHALL generate a 4-character alphanumeric Device_Prefix using cryptographically random characters and store it in settings under the key `billPrefix`.
2. THE System SHALL read the Device_Prefix from settings on every bill generation without regenerating it.
3. WHEN the Bill_Counter has not yet been initialised for this device, THE System SHALL initialise it to 1 and store it in settings under the key `billCounter`.
4. THE System SHALL format Bill_Number as `{Device_Prefix}-{zero-padded 4-digit Bill_Counter}` (e.g. `AB12-0001`).
5. WHEN a bill is successfully generated and stored, THE System SHALL increment the Bill_Counter by 1 and persist the new value to settings.
6. THE System SHALL assign the Bill_Number to the bill before PDF generation begins.
7. IF bill generation or storage fails after Bill_Number assignment, THE System SHALL NOT increment the Bill_Counter.

---

### Requirement 3: PDF Generation

**User Story:** As a shop owner, I want to generate a formatted PDF bill on my device, so that I can share it with my customer without needing an internet connection.

#### Acceptance Criteria

1. WHEN the `makePdf` action is triggered, THE System SHALL generate a PDF bill entirely on the device using the BillData assembled from the linked record and settings.
2. THE System SHALL NOT make any network request during PDF generation.
3. THE System SHALL include the following sections in the PDF, in order: shop name header, bill number and date, customer name, line items table, subtotal row, discount row, tax row, net total row, paid amount row, balance due row, and bill note footer.
4. THE System SHALL format every monetary amount in the PDF according to `settings.currency`, with no decimal places unless the currency requires sub-unit display.
5. THE System SHALL display the bill date as the date on which the bill was generated, formatted as `DD/MM/YYYY`.
6. THE System SHALL display line items in the same order they appear in the BillData line items list.
7. THE System SHALL display the bill number in the PDF header.
8. WHERE `settings.shopName` is absent, THE System SHALL omit the shop name header section from the PDF.
9. WHERE `settings.billNote` is absent, THE System SHALL omit the bill note footer section from the PDF.

---

### Requirement 4: Text Rendering for Indian Scripts and Currency Symbols

**User Story:** As a shop owner who writes in Hindi, Tamil, or other Indian scripts and uses the ₹ sign, I want the PDF to show my text correctly without the app shipping a large font file, so that my customers can read bills in their language.

#### Acceptance Criteria

1. WHEN every character in a Text_Line is within the Latin-1 Unicode range (U+0000–U+00FF), THE System SHALL draw that Text_Line using jsPDF's built-in Helvetica font.
2. WHEN a Text_Line contains any character outside the Latin-1 Unicode range (for example Devanagari, Tamil, or the ₹ sign), THE System SHALL render the entire Text_Line to an off-screen canvas using the device's installed fonts and place the result in the PDF as an image.
3. THE System SHALL render each canvas-rendered Text_Line at a resolution of at least 300 DPI relative to the size at which the image is placed in the PDF.
4. THE System SHALL place a canvas-rendered Text_Line with the same position, alignment, baseline, apparent font size, and weight as the equivalent Helvetica Text_Line.
5. THE System SHALL NOT bundle, embed, or download any font file for PDF generation.
6. IF the canvas 2D context is unavailable, THEN THE System SHALL replace each character outside the Latin-1 range in that Text_Line with "?", draw it using Helvetica, and log a warning without throwing.
---

### Requirement 5: Sharing

**User Story:** As a shop owner, I want to send the PDF bill and a short summary to my customer via WhatsApp or as a file, so that they receive a record of the transaction.

#### Acceptance Criteria

1. WHEN a PDF bill has been generated, THE System SHALL offer to share it using the Web Share API (`navigator.share`) with the PDF as a file attachment.
2. WHEN `navigator.share` is unavailable or the share call fails, THE System SHALL trigger a browser download of the PDF file instead.
3. THE System SHALL name the downloaded or shared PDF file `bill-{Bill_Number}.pdf`.
4. WHEN a PDF bill has been generated, THE System SHALL compose a WhatsApp text summary containing: shop name, bill number, net total (formatted by currency), and balance due (formatted by currency).
5. THE System SHALL open the WhatsApp text summary as a `wa.me` link using `settings.whatsapp` as the recipient number.
6. THE System SHALL NEVER automatically send any WhatsApp message; the owner must tap Send in WhatsApp.
7. WHERE `settings.whatsapp` is absent, THE System SHALL open the `wa.me` link without a pre-filled recipient number.

---

### Requirement 6: Send Reminder

**User Story:** As a shop owner, I want to send a payment reminder to a customer with an outstanding balance, so that I can recover money owed without manually composing the message.

#### Acceptance Criteria

1. WHEN the owner triggers "Send reminder" for a stored bill, THE System SHALL compose a WhatsApp message in the format: `"Hi {customerName}, your balance of {balanceDue} is due on bill {billNumber}."` with balanceDue formatted according to `settings.currency`.
2. THE System SHALL open the composed reminder as a `wa.me` link using `settings.whatsapp` as the recipient number.
3. THE System SHALL NEVER automatically send the reminder message; the owner must tap Send in WhatsApp.
4. WHERE `settings.whatsapp` is absent, THE System SHALL open the `wa.me` link without a pre-filled recipient number.
5. WHEN balance due is zero or negative, THE System SHALL NOT offer the "Send reminder" action for that bill.

---

### Requirement 7: Bill Storage

**User Story:** As a shop owner, I want every generated bill to be saved locally, so that I can review past bills and send reminders later without regenerating them.

#### Acceptance Criteria

1. WHEN a PDF bill is successfully generated, THE System SHALL insert a row into the `bills` table containing: `stackId`, `createdAt` (ISO 8601 timestamp), and a `data` object holding all BillData fields in integer minor units.
2. THE System SHALL include the originating `RecordRow` id in the `data` object so the bill is linked to its source record.
3. THE System SHALL validate the BillData object against a Zod schema before writing it to the `bills` table.
4. IF the Zod validation of BillData fails, THE System SHALL abort storage, surface an error message to the owner, and NOT write any row to the `bills` table.
5. IF the IndexedDB write fails, THE System SHALL surface an error message to the owner and NOT partially write the bill row.
6. THE System SHALL store every monetary field in the stored `data` object as an integer number of minor units, never as a float.

---

### Requirement 8: makePdf Action Wiring

**User Story:** As a stack builder, I want the `makePdf` ButtonAction to trigger bill generation when tapped, so that owners can initiate billing directly from a card button.

#### Acceptance Criteria

1. WHEN the `makePdf` ButtonAction is executed by the action runner, THE System SHALL invoke the bill generation pipeline using the current record, the stack's settings, and the action's `template` field.
2. WHERE the action's `template` field is `"default"`, THE System SHALL apply the default bill layout.
3. IF the action's `template` field is not `"default"`, THE System SHALL log a warning and skip bill generation without throwing an unhandled error.
4. THE System SHALL pass the `stackId` to bill generation so the bill row is stored against the correct stack.
5. IF bill generation fails for any reason, THE System SHALL surface an error message to the owner without halting any remaining actions in the same ButtonAction list.

---

### Requirement 9: Property Tests

**User Story:** As a developer, I want automated property tests to verify bill total arithmetic, so that rounding and summation errors are caught for any input.

#### Acceptance Criteria

1. THE System SHALL include a property test that, for any array of line items (each with an integer quantity and integer unit price in minor units) and any integer discount and tax values, asserts that the computed net total equals the sum of all line item totals minus discount plus tax.
2. THE System SHALL include a property test that asserts balance due equals net total minus paid amount for any integer net total and integer paid amount.
3. THE System SHALL run a minimum of 100 iterations for each bill arithmetic property test.
4. THE System SHALL assert in the property tests that no monetary computed value is ever a non-integer (float) number.

---

### Requirement 10: Non-Functional Requirements

**User Story:** As a developer and owner, I want the bills module to be safe, offline-capable, and type-correct, so that it cannot compromise device data or fail in the field.

#### Acceptance Criteria

1. THE System SHALL NOT use `eval`, `new Function`, `innerHTML` with bill or record content, or `dangerouslySetInnerHTML` anywhere in the bills module.
2. THE System SHALL validate all external inputs (record data, settings values, action template field) with Zod before use.
3. THE System SHALL compile the bills module under TypeScript `strict: true` with no `any` types unless each usage is commented with a reason.
4. THE System SHALL generate PDFs, store bills, and compose sharing links without any network call, so that all bill operations work when the device is offline.
5. THE System SHALL store and compute all monetary values as integers in minor units; no floating-point arithmetic is permitted on monetary values.
