# Requirements Document

## Introduction

The ai-builder feature adds a conversational AI layer to Pocket Stacks. Users talk or type to create a new stack from scratch or to edit an existing one. A request carries only the user's message and the current stack structure — never any records — to an AWS Lambda that calls Amazon Bedrock and returns either a complete Stack (create) or an ordered array of Patch operations (edit). Every response is validated with Zod before touching the database; a failed response triggers one automatic repair attempt, and if that also fails the error is shown to the user and the last valid stack version stays in place. Each patch is applied to a deep copy of the stack, the copy is validated with StackSchema and smoke-rendered, and only then written as a new version through the applyPatch mechanism from the local-data spec. The chat editor lives in a persistent bottom drawer that stays open while the user switches between build mode and use mode. AI controls are disabled while the device is offline and re-enabled automatically when connectivity returns. Each device receives one anonymous UUID v4 token stored in the settings table; this token is sent as a header on every Lambda request and is used only for rate limiting.

---

## Glossary

- **Stack**: a JSON app description validated by `StackSchema` as defined in the card-engine spec.
- **Patch**: one of the atomic patch operations defined in the card-engine spec (`addField`, `removeField`, `renameCard`, `addComponent`, `updateComponent`, `setFormula`, `addQuestion`, and their inverses).
- **PatchArray**: an ordered list of Patch operations returned by the Lambda for an edit request.
- **Device Token**: a UUID v4 string generated once per device, stored in the settings table, and sent as a header on every Lambda request for rate-limiting purposes only.
- **Lambda**: the AWS Lambda function behind API Gateway that receives AI requests and calls Amazon Bedrock.
- **Repair Attempt**: a second Lambda call that includes the original request plus the validation error message from the first failed response, asking the model to correct its output.
- **Smoke-render**: calling `renderToStaticMarkup` on each card of a candidate stack, as defined in the card-engine spec, to verify the stack is renderable before saving.
- **Chat Drawer**: the persistent bottom-drawer UI panel through which the user sends messages and reads AI responses.
- **System**: the ai-builder feature of Pocket Stacks (Lambda backend, client request layer, validation pipeline, patch application pipeline, chat drawer UI, offline guard, and device token management).

---

## Requirements

### Requirement 1: Lambda and Bedrock Backend

**User Story:** As a developer building or editing a stack, I want an AWS Lambda to call Amazon Bedrock with my message and stack structure, so that the AI can return a usable Stack or Patch array without my prompts or data being stored.

#### Acceptance Criteria

1. WHEN the Lambda receives a create request, THE System SHALL send a structured prompt to Amazon Bedrock instructing the model to return a single valid JSON object matching the Stack shape.
2. WHEN the Lambda receives an edit request, THE System SHALL send a structured prompt to Amazon Bedrock instructing the model to return a JSON array of Patch operations.
3. WHEN the Lambda is deployed, THE System SHALL read the Bedrock model identifier exclusively from an environment variable and SHALL NOT hard-code the model identifier in the Lambda source.
4. WHEN the Lambda handles any request, THE System SHALL NOT log the user's message text or the stack structure to any log sink.
5. WHEN the Lambda handles any request, THE System SHALL NOT persist any request data, response data, or intermediate data to any storage service.
6. WHEN the Lambda returns a response, THE System SHALL return the raw model output as a JSON body with an HTTP 200 status so the client can perform its own Zod validation.
7. WHEN the Lambda receives a request, THE System SHALL enforce a per-token request rate limit and SHALL return HTTP 429 with a `Retry-After` header value in seconds when the limit is exceeded.
8. IF the Bedrock API call fails or times out, THEN THE System SHALL return an HTTP 502 response with a plain-English error message and SHALL NOT return a partial or malformed JSON body.

---

### Requirement 2: Client Request Shape

**User Story:** As the client sending an AI request, I want to send only the minimum necessary data, so that user records and sensitive information never leave the device.

#### Acceptance Criteria

1. WHEN the client sends an AI request, THE System SHALL include the user's message text and the current stack structure as the request body.
2. WHEN the client sends an AI request, THE System SHALL NOT include any record rows, bill rows, import rows, or any other collection data in the request body.
3. WHEN the client sends an AI request, THE System SHALL include the Device Token in a request header.
4. WHEN the client sends an AI request, THE System SHALL send the request exclusively over HTTPS.
5. WHEN the client sends an AI request, THE System SHALL NOT send the Device Token to any endpoint other than the configured Lambda URL.

---

### Requirement 3: AI Output Validation

**User Story:** As a user, I want every AI response validated before it touches my data, so that a bad model output can never corrupt my stack or the database.

#### Acceptance Criteria

1. WHEN the Lambda returns a create response, THE System SHALL parse the response body and validate it against `StackSchema` before applying any change to the database.
2. WHEN the Lambda returns an edit response, THE System SHALL parse the response body and validate it against a Zod schema that accepts an array of Patch objects before applying any change to the database.
3. IF a create response fails `StackSchema` validation, THEN THE System SHALL send one automatic repair request to the Lambda that includes the original message, the original stack structure, and the Zod validation error message.
4. IF an edit response fails Patch array validation, THEN THE System SHALL send one automatic repair request to the Lambda that includes the original message, the original stack structure, and the Zod validation error message.
5. IF the repair response also fails validation, THEN THE System SHALL discard all outputs, leave the existing stack version unchanged, and display a plain-English error message to the user.
6. WHEN any validation step throws, THE System SHALL NOT write to the database, modify the stack in memory, or modify the DOM with the rejected content.
7. WHEN the client validates AI output, THE System SHALL strip unknown keys from every object in the parsed value before passing it to the patch pipeline.

---

### Requirement 4: Patch Application Pipeline

**User Story:** As a user, I want each AI-generated edit to be safely applied and stored as a reversible version, so that I can undo any AI change with one action.

#### Acceptance Criteria

1. WHEN a validated PatchArray is ready to apply, THE System SHALL apply each Patch in order to a deep copy of the current stack and SHALL NOT mutate the live stack during this process.
2. WHEN all patches in the array have been applied to the deep copy, THE System SHALL validate the resulting stack with `StackSchema.parse` and SHALL abort the entire pipeline without writing anything if validation fails.
3. WHEN `StackSchema.parse` succeeds on the patched copy, THE System SHALL smoke-render every card in the patched stack using `renderToStaticMarkup` and SHALL abort the pipeline without writing anything if any card throws.
4. WHEN the smoke-render passes for all cards, THE System SHALL save the patched stack as a new version using the `applyPatch` mechanism defined in the local-data spec, so that the change is recorded with a forward patch and its exact inverse patch.
5. IF any step in the pipeline fails, THEN THE System SHALL leave the existing stack version and version history rows unchanged.
6. WHEN a create response produces a full Stack that passes validation and smoke-render, THE System SHALL save it as the initial version of a new stack using the same version-history mechanism.

---

### Requirement 5: Chat Editor UI

**User Story:** As a user, I want a persistent chat drawer at the bottom of the screen, so that I can converse with the AI without leaving the card I am currently viewing.

#### Acceptance Criteria

1. WHEN the user opens the chat editor, THE System SHALL display a bottom drawer that overlays the lower portion of the screen without hiding the card navigation controls.
2. WHEN the user submits a message, THE System SHALL display the user's message in the chat drawer aligned to the right side.
3. WHEN the AI responds, THE System SHALL display the AI's response in the chat drawer aligned to the left side.
4. WHEN the AI is processing a request, THE System SHALL display a visible in-progress indicator in the chat drawer.
5. WHEN the user navigates between cards using the card engine renderer, THE System SHALL keep the chat drawer open and preserve the message history.
6. WHEN the chat drawer is open on a device with Web Speech API support, THE System SHALL provide a voice input control that captures speech and places the recognised text into the message input field.
7. WHEN Web Speech API is not available on the device, THE System SHALL fall back to a plain text input field for entering messages.
8. WHEN the chat drawer is rendered, THE System SHALL apply a 2px solid black top border, a pixel font header, and a white background consistent with the retro style guide.
9. WHEN any interactive control in the chat drawer is rendered, THE System SHALL ensure the tap target is at least 44px tall.
10. WHEN the AI responds with a successful edit, THE System SHALL display a confirmation message in the chat drawer identifying the number of patches applied.
11. WHEN the AI responds with a failed edit, THE System SHALL display the plain-English error message in the chat drawer without exposing raw Zod error details.

---

### Requirement 6: Offline and Failure Guard

**User Story:** As a user, I want AI controls to disable gracefully when I am offline, and I want my stack to stay intact if an AI call fails, so that I never lose work.

#### Acceptance Criteria

1. WHILE the device is offline, THE System SHALL disable all AI controls in the chat drawer and SHALL indicate to the user why they are disabled.
2. WHEN the device transitions from offline to online, THE System SHALL re-enable the AI controls in the chat drawer without requiring a page reload.
3. IF an AI request fails for any reason (network error, HTTP error, validation failure, pipeline failure), THEN THE System SHALL leave the most recent valid stack version unchanged.
4. WHEN the Lambda returns HTTP 429, THE System SHALL display the remaining wait time in seconds derived from the `Retry-After` header and SHALL automatically re-enable the send control after the wait time elapses.
5. WHILE a 429 countdown is active, THE System SHALL prevent the user from sending additional AI requests.
6. WHEN the device is offline, THE System SHALL display the offline badge with the text "Offline: using works, AI editing paused." as defined in the local-data spec.

---

### Requirement 7: Device Token

**User Story:** As a user, I want my device to have an anonymous identifier used only for rate limiting, so that the AI feature works without an account and without tracking me.

#### Acceptance Criteria

1. WHEN the app initialises for the first time on a device, THE System SHALL generate a UUID v4 string as the Device Token and SHALL store it in the settings table under a reserved key.
2. WHEN the app initialises and a Device Token already exists in the settings table, THE System SHALL reuse the existing token and SHALL NOT generate a new one.
3. WHEN the client sends any AI request, THE System SHALL include the Device Token in a designated request header.
4. THE System SHALL NOT transmit the Device Token to any endpoint other than the configured Lambda URL.
5. THE System SHALL NOT use the Device Token to identify, track, or associate the user across any sessions or in any external service.
6. WHEN the Device Token is read from the settings table, THE System SHALL validate that it conforms to UUID v4 format before using it and SHALL generate a new UUID v4 and overwrite the stored value if it does not conform.

---

### Requirement 8: Property Tests

**User Story:** As a developer, I want automated property tests for patch-inverse identity and AI output rejection, so that I can verify correctness across a wide range of inputs.

#### Acceptance Criteria

1. FOR any valid `Stack` value and any `Patch` and its exact `inversePatch` applicable to that stack, WHEN the patch is applied and then the inverse patch is applied, THE System SHALL produce a stack that is deeply equal to the original stack.
2. FOR any string value that is not a structurally valid `StackSchema` JSON object, WHEN the client-side create validation runs on that string, THE System SHALL throw and SHALL NOT apply any change to the database.
3. FOR any string value that is not a structurally valid array of Patch objects, WHEN the client-side edit validation runs on that string, THE System SHALL throw and SHALL NOT apply any change to the database.
4. WHEN the patch-inverse identity property test runs, THE System SHALL execute at least 50 iterations.
5. WHEN the malicious-JSON rejection property test runs, THE System SHALL execute at least 100 iterations.
6. WHEN the `maliciousJsonArbitrary` used in property tests is built, THE System SHALL generate values by combining random strings, structurally invalid JSON, objects with wrong field types, and objects missing required fields — not by filtering valid schemas.

---

### Requirement 9: Non-Functional Requirements

**User Story:** As a developer, I want the AI builder to be safe, correct, and maintainable, so that it cannot corrupt data or compromise user privacy.

#### Acceptance Criteria

1. THE System SHALL NOT use `eval`, `new Function`, `innerHTML` with any AI-generated content, or `dangerouslySetInnerHTML` in any file under `src/ai/`.
2. WHEN any data arrives from the Lambda, THE System SHALL validate it with the corresponding Zod schema before writing to the database, modifying the stack in memory, or modifying the DOM.
3. THE System SHALL compile all files under `src/ai/` under TypeScript `strict: true` with no unacknowledged `any`.
4. THE System SHALL NOT make any network request from files under `src/ai/` to any URL other than the configured Lambda endpoint.
5. THE System SHALL NOT send any record rows, bill rows, import rows, or collection data to the Lambda under any code path.
6. WHEN the Lambda is configured, THE System SHALL read the Bedrock model identifier from an environment variable and SHALL NOT allow the model identifier to appear as a string literal in the Lambda source.
7. WHEN the Lambda handles a request, THE System SHALL NOT write the user's message text, the stack structure, or any personally identifiable information to any log group, metric, or external service.
