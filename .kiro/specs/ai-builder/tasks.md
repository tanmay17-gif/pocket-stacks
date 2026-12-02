# Implementation Plan: ai-builder

## Tasks

- [x] 1. Device token
  - [x] 1.1 Implement `getOrCreateDeviceToken` in `src/ai/deviceToken.ts`
    - Import `getSetting` and `setSetting` from the local-data settings repository.
    - Define `UUID_V4_RE` regex constant and test stored values against it per DS-TOKEN.
    - Call `crypto.randomUUID()` to generate a fresh token when none exists or when the stored value fails the regex; persist the new token before returning it per DS-TOKEN.
    - Return the existing token unchanged when it passes the UUID v4 regex per DS-TOKEN.
    - _Requirements: 7.1, 7.2, 7.4, 7.5, 7.6_

- [x] 2. AI validation and repair
  - [x] 2.1 Define shared types and schemas in `src/ai/validate.ts`
    - Define `AIValidationError extends Error` carrying a `zodIssues` field per DS-VAL.
    - Define `PatchWithInverse` type extending `Patch` with an `inverse: Patch` field per DS-VAL.
    - Implement `PatchWithInverseSchema` as a discriminated union over all 7 patch types, each arm adding an `inverse` field that is itself a `Patch` discriminated union; strip unknown keys per DS-VAL.
    - Implement `PatchArraySchema = z.array(PatchWithInverseSchema).min(1).max(50)` per DS-VAL.
    - _Requirements: 3.2, 3.6, 3.7, 9.1, 9.3_
  - [x] 2.2 Implement `validateCreateResponse` and `validateEditResponse`
    - `validateCreateResponse(raw: unknown): Stack` — run `StackSchema.strip().safeParse(raw)`; throw `AIValidationError` with Zod issues on failure per DS-VAL.
    - `validateEditResponse(raw: unknown): PatchWithInverse[]` — run `PatchArraySchema.safeParse(raw)`; throw `AIValidationError` with Zod issues on failure per DS-VAL.
    - _Requirements: 3.1, 3.2, 3.6, 3.7_
  - [x] 2.3 Implement `repairLoop` and `fetchAndValidate` orchestrator
    - `repairLoop` builds a repair message from `zodError.message`, calls `callAI` once with that message, re-validates the response; throws `AIValidationError` if the repair response also fails — no further retries per DS-VAL.
    - `fetchAndValidate(request, deviceToken)` calls `callAI`, runs the appropriate validator, and invokes `repairLoop` on the first `AIValidationError` per DS-VAL.
    - _Requirements: 3.3, 3.4, 3.5, 9.1, 9.2_

- [x] 3. AI client
  - [x] 3.1 Define error types and implement `callAI` in `src/ai/client.ts`
    - Define `AIError extends Error` and `RateLimitError extends AIError` carrying `retryAfterSeconds` per DS-CLIENT.
    - Define `AIRequest` and `AIResponse` discriminated union types per DS-CLIENT.
    - `callAI(request, deviceToken)` POSTs to `import.meta.env.VITE_API_URL` with `Content-Type: application/json` and `X-Device-Token: deviceToken` headers; the request body contains only `mode`, `message`, and `stack` — never record rows or collection data per DS-CLIENT.
    - Parse `retryAfter` from the response body and throw `RateLimitError(retryAfterSeconds)` on HTTP 429 per DS-CLIENT.
    - Throw `AIError` for any other non-OK response; catch `fetch` network failures and re-throw as `AIError` with a user-friendly message per DS-CLIENT.
    - Return `response.json()` as `unknown` for downstream Zod validation; no `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML` per DS-CLIENT.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 6.4, 9.1, 9.2, 9.4_

- [x] 4. Lambda handler
  - [x] 4.1 Set up Lambda project files
    - Create `infra/package.json` with Lambda dependencies: `@aws-sdk/client-bedrock-runtime`, `zod`, and `esbuild` as a build dependency per DS-LAMBDA.
    - Create `infra/tsconfig.json` targeting Node 22 (`"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"strict": true`) per DS-LAMBDA.
    - Create `infra/types.ts` with `AIRequestBody`, `PatchWithInverse`, `CreateResponse`, `EditResponse`, and `AIResponseBody` types per DS-LAMBDA.
    - _Requirements: 1.3, 9.3_
  - [x] 4.2 Implement the Lambda handler in `infra/handler.ts`
    - Define `AIRequestBodySchema` as a `z.discriminatedUnion('mode', [...])` validating `create` and `edit` arms, with `message` capped at 2000 characters and `stack` required for `edit` per DS-LAMBDA.
    - Read the Bedrock model identifier exclusively from `process.env.BEDROCK_MODEL_ID` — never as a string literal; read `process.env.ALLOWED_ORIGIN` for CORS per DS-LAMBDA.
    - Implement `buildSystemPrompt(mode)` returning a prompt string that instructs Bedrock to return a full Stack JSON for `create` or a patch array for `edit` per DS-LAMBDA.
    - Implement `buildUserContent(body)` combining the user message and stack JSON for `edit`; it must never include records per DS-LAMBDA.
    - Implement `invokeModel(systemPrompt, userContent)` using `BedrockRuntimeClient` and `InvokeModelCommand`; return raw text; log only `method`, `mode`, and `statusCode` — never the message text, stack, or model response per DS-LAMBDA.
    - Return HTTP 400 on Zod validation failure, HTTP 429 with `Retry-After` header on rate limit, HTTP 502 on Bedrock error; return the raw model output with HTTP 200 on success per DS-LAMBDA.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 9.5, 9.6, 9.7_

- [x] 5. Patch application pipeline
  - [x] 5.1 Implement `applyAIPatch` in `src/ai/pipeline.ts`
    - Deep-clone the current stack with `structuredClone`; apply each patch in order using `applyPatchToStack` from local-data — do not mutate the live stack per DS-PIPE.
    - Run `StackSchema.parse(working)` on the modified copy; abort immediately without any DB write if parsing fails per DS-PIPE.
    - Smoke-render every card with `renderToStaticMarkup(<CardRenderer ... records={[]} />)` using `stubNavigation`; abort without any DB write if any card throws per DS-PIPE.
    - Only after both checks pass, call `applyPatch(stackId, p, p.inverse, db)` once for each patch so each edit is a separately undoable `stackVersions` row per DS-PIPE.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_
  - [x] 5.2 Implement `createStackFromAI` in `src/ai/pipeline.ts`
    - Run `StackSchema.parse(result)` before any write; abort on failure per DS-PIPE.
    - Smoke-render all cards using the same loop as `applyAIPatch`; abort if any card throws per DS-PIPE.
    - Generate a nanoid, call `saveStack` via local-data, and return the new stack ID per DS-PIPE.
    - _Requirements: 4.6, 3.1_

- [x] 6. Offline guard and rate-limit guard
  - [x] 6.1 Implement `withOnlineGuard` and `OfflineError` in `src/ai/guard.ts`
    - Define `OfflineError extends Error` per DS-OFFLINE.
    - `withOnlineGuard<T>(fn)` checks `navigator.onLine`; throws `OfflineError` without calling `fn` when offline per DS-OFFLINE.
    - _Requirements: 6.1, 6.3_
  - [x] 6.2 Implement `withRateLimitGuard` in `src/ai/guard.ts`
    - Catch `RateLimitError`; call `onWait(retryAfterSeconds)` to surface the countdown to the caller; sleep for the indicated duration, then retry `fn` once; any subsequent `RateLimitError` propagates without further retry per DS-OFFLINE.
    - _Requirements: 6.4, 6.5_

- [x] 7. Chat editor UI
  - [x] 7.1 Implement `ChatMessage` component in `src/ui/ChatMessage.tsx`
    - Render a `.retro-card` div with `border: 2px solid #000`, `box-shadow: 3px 3px 0 #000`, `border-radius: 0` per DS-CHAT.
    - Right-align user messages (`margin-left: auto`) and left-align AI messages (`margin-right: auto`) per DS-CHAT.
    - Display the role label in `font-family: var(--font-pixel)` and message text in `font-family: var(--font-body)` at minimum 16px per DS-CHAT.
    - _Requirements: 5.2, 5.3, 5.8_
  - [x] 7.2 Implement `ChatEditor` layout and state in `src/ui/ChatEditor.tsx`
    - Fix the drawer to `position: fixed; bottom: 0; left: 0; right: 0; border-top: 3px solid #000; background: #fff; z-index: 100` per DS-CHAT.
    - Implement collapsed (44px handle bar showing last message preview) and expanded (40vh scrollable message list) states per DS-CHAT.
    - Render `<textarea>` and Send `<button>` both with `minHeight: 44px`; render `<MicButton>` only when `SpeechRecognitionAPI` is defined — always render the textarea fallback per DS-CHAT.
    - Disable textarea, Send, and mic when `isLoading`, `!isOnline`, or `countdown !== null` per DS-CHAT.
    - Show a pulsing `"..."` AI message bubble while `isLoading` is true; respect `prefers-reduced-motion` per DS-CHAT.
    - _Requirements: 5.1, 5.4, 5.5, 5.7, 5.8, 5.9, 6.1, 6.2_
  - [x] 7.3 Implement the send handler and voice input in `src/ui/ChatEditor.tsx`
    - On send: append the user message, set `isLoading = true`, retrieve the device token, call `withOnlineGuard(() => fetchAndValidate(...))`, then call `applyAIPatch` or `createStackFromAI` per DS-CHAT.
    - Append a plain-English confirmation AI message ("Applied N patches." / "Created your stack.") on success; append a plain-English error message on `AIError` or `AIValidationError` — never raw Zod issue strings per DS-CHAT.
    - Set `isLoading = false` in a `finally` block; call `onCreated` or `onEdited` callbacks as appropriate per DS-CHAT.
    - Implement voice input using `SpeechRecognitionAPI`; fill `input` from `onresult` transcripts; set `isListening` on start and clear it on `onend`/`onerror`; invert mic button colours when active per DS-VOICE.
    - On `RateLimitError` from `withRateLimitGuard`: set `countdown` to `retryAfterSeconds`, tick it down with `setInterval`, clear when it reaches 0, show a countdown AI message bubble per DS-CHAT.
    - _Requirements: 5.6, 5.7, 5.10, 5.11, 6.4, 6.5, 9.1_

- [x] 8. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Property tests
  - [x] 9.1 Build test arbitraries in `src/ai/ai.test.ts`
    - Build `patchArbitrary` as `fc.oneof(...)` over all 7 patch types (`addField`, `removeField`, `renameCard`, `addComponent`, `updateComponent`, `setFormula`, `addQuestion`), generating structurally valid `{ patch, inversePatch }` pairs constructively — not by filtering — per DS-TST.
    - Build `maliciousJsonArbitrary` using `fc.oneof` over at least five structurally invalid cases: random strings, `null`, `undefined`, `{}`, objects with wrong field types, objects missing required fields — not by filtering valid schemas per DS-TST.
    - Import `stackArbitrary` from `src/engine/engine.test.ts` per DS-TST.
    - _Requirements: 8.6_
  - [ ]* 9.2 Write property test for patch-inverse identity
    - **Property 1: Patch-inverse identity**
    - **Validates: Requirements 8.1, 4.1**
    - For any `(stack, { patch, inversePatch })` from `fc.tuple(stackArbitrary, patchArbitrary)`, apply the patch to a `structuredClone` of the stack with `applyPatchToStack`, then apply the inverse, assert the result is deeply equal to the original; `numRuns: 50`; no DB instance required; tag `// Feature: ai-builder, Property 1: Patch-inverse identity`.
  - [ ]* 9.3 Write property test for create validation rejecting malicious JSON
    - **Property 2: Malicious JSON always rejected by create validation**
    - **Validates: Requirements 8.2, 3.1, 3.6**
    - For any value from `maliciousJsonArbitrary`, assert `() => validateCreateResponse(raw)` throws; `numRuns: 100`; tag `// Feature: ai-builder, Property 2: Malicious JSON always rejected by create validation`.
  - [ ]* 9.4 Write property test for edit validation rejecting malicious JSON
    - **Property 3: Malicious JSON always rejected by edit validation**
    - **Validates: Requirements 8.3, 3.2, 3.6**
    - For any value from `maliciousJsonArbitrary`, assert `() => validateEditResponse(raw)` throws; `numRuns: 100`; tag `// Feature: ai-builder, Property 3: Malicious JSON always rejected by edit validation`.
  - [ ]* 9.5 Write property test for unknown key stripping
    - **Property 4: Unknown keys are stripped on validation**
    - **Validates: Requirements 3.7**
    - For any `(stack, extraKeys)` from `fc.tuple(stackArbitrary, fc.dictionary(fc.string({minLength:1,maxLength:20}), fc.jsonValue()))`, call `validateCreateResponse({ ...stack, ...extraKeys })`, assert the result is deeply equal to the original `stack` with no injected keys present; `numRuns: 100`; tag `// Feature: ai-builder, Property 4: Unknown keys are stripped on validation`.
  - [ ]* 9.6 Write property test for device token reuse
    - **Property 5: Device token reuse for valid tokens**
    - **Validates: Requirements 7.2, 7.6**
    - For any string matching `UUID_V4_RE` generated via `fc.string({minLength:36,maxLength:36}).filter(s => UUID_V4_RE.test(s))`, pre-store it with `setSetting`, call `getOrCreateDeviceToken(db)`, assert the returned value equals the pre-stored token; use `fake-indexeddb` for the in-memory DB; `numRuns: 100`; tag `// Feature: ai-builder, Property 5: Device token reuse for valid tokens`.

- [x] 10. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- All files under `src/ai/` must compile under TypeScript `strict: true` with no unacknowledged `any` (REQ-9.3).
- Property tests for device token (9.6) require `fake-indexeddb` in `devDependencies`.
- No task involves running the app in a browser — all done-when criteria are verifiable via `npm run build` or `npm test`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "4.1"] },
    { "id": 1, "tasks": ["2.2", "4.2"] },
    { "id": 2, "tasks": ["2.3", "3.1"] },
    { "id": 3, "tasks": ["5.1", "5.2", "6.1"] },
    { "id": 4, "tasks": ["6.2"] },
    { "id": 5, "tasks": ["7.1"] },
    { "id": 6, "tasks": ["7.2"] },
    { "id": 7, "tasks": ["7.3"] },
    { "id": 8, "tasks": ["8"] },
    { "id": 9, "tasks": ["9.1"] },
    { "id": 10, "tasks": ["9.2", "9.3", "9.4", "9.5", "9.6"] },
    { "id": 11, "tasks": ["10"] }
  ]
}
```
