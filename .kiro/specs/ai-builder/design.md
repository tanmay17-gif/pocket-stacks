# Design: ai-builder

## Overview

The ai-builder feature adds a conversational AI layer to Pocket Stacks. It consists of seven modules:

1. **Lambda handler** (`infra/handler.ts`) — receives AI requests, calls Amazon Bedrock, returns raw model output.
2. **AI client** (`src/ai/client.ts`) — sends requests over HTTPS with the device token header; handles HTTP errors.
3. **Validation and repair** (`src/ai/validate.ts`) — parses and validates AI output with Zod; retries once on failure.
4. **Patch application pipeline** (`src/ai/pipeline.ts`) — applies validated patches to a deep copy, smoke-renders, then writes to IndexedDB.
5. **Chat editor UI** (`src/ui/ChatEditor.tsx`) — persistent bottom drawer; voice input; retro style; online guard.
6. **Offline and failure guard** (`src/ai/guard.ts`) — prevents network calls when offline; handles rate-limit countdowns.
7. **Device token** (`src/ai/deviceToken.ts`) — one anonymous UUID v4 per device, stored in the settings table.

The design builds on two existing specs:

- **card-engine**: `Stack`, `Card`, `Component`, `Field`, `ButtonAction` types; `StackSchema`; `loadStack`; `parseFormula`; patch operations (`addField`, `removeField`, `renameCard`, `addComponent`, `updateComponent`, `setFormula`, `addQuestion`) each with an exact inverse; `renderToStaticMarkup` smoke-render.
- **local-data**: `PocketStacksDB`; `applyPatch(stackId, patch, inversePatch, db)`; settings table; `useOnlineStatus`; `OfflineBadge`.

No user records ever leave the device. The Lambda stores nothing and logs nothing about prompts. Every AI response is validated with Zod before any change reaches IndexedDB.

---

## Architecture

```mermaid
flowchart TD
    A[ChatEditor\nsrc/ui/ChatEditor.tsx] -->|AIRequest| B[guard.ts\nwithOnlineGuard]
    B -->|AIRequest + deviceToken| C[client.ts\ncallAI]
    C -->|HTTPS POST| D[API Gateway\n+ Lambda infra/handler.ts]
    D -->|InvokeModelCommand| E[Amazon Bedrock]
    E -->|raw JSON| D
    D -->|{ result } or { patches }| C
    C -->|raw unknown| F[validate.ts\nvalidateCreate / validateEdit]
    F -->|repair loop on failure| C
    F -->|Stack or PatchWithInverse\[\]| G[pipeline.ts\napplyAIPatch / createStackFromAI]
    G -->|applyPatch| H[local-data\nversionHistory.ts]
    H --> I[(IndexedDB\nDexie)]
    A -->|useOnlineStatus| J[local-data\nstorage.ts]
    A -->|deviceToken| K[deviceToken.ts\ngetOrCreateDeviceToken]
    K --> I
```

The card engine and local-data layer are unmodified by this spec. The AI layer sits entirely in `src/ai/` and `infra/`; the only changes to `src/ui/` are the new `ChatEditor.tsx` and `ChatMessage.tsx` files.

---

## Components and Interfaces

### DS-LAMBDA — Lambda handler (`infra/handler.ts`)

**Routing decision**: a single `POST /ai` endpoint with a `mode` field rather than two separate routes. One route means one CORS configuration, one API Gateway resource, and one set of IAM permissions. The `mode` field makes the distinction explicit in the type system.

**Runtime**: Node 22, TypeScript compiled by esbuild before deploy. `esbuild` is listed as a Lambda build dependency in `infra/package.json`; the compiled bundle is what gets deployed.

**Environment variables**:
- `BEDROCK_MODEL_ID` — the Bedrock model identifier. Never appears as a string literal in the source (REQ-1.3, REQ-9.6).
- `ALLOWED_ORIGIN` — the Amplify domain for CORS.

**Request/response types**:

```ts
// infra/types.ts (shared between handler and client)

interface AIRequestBody {
  mode:    "create" | "edit"
  message: string
  stack?:  Stack   // required when mode === "edit", optional for "create"
}

interface PatchWithInverse {
  type:    string
  // ...all forward-patch fields for the given type
  inverse: {
    type: string
    // ...all inverse-patch fields
  }
}

interface CreateResponse {
  result: Stack
}

interface EditResponse {
  patches: PatchWithInverse[]
}

type AIResponseBody = CreateResponse | EditResponse
```

The Lambda validates the request body with Zod before doing anything else (REQ-1.1, REQ-1.2):

```ts
const AIRequestBodySchema = z.discriminatedUnion('mode', [
  z.object({
    mode:    z.literal('create'),
    message: z.string().min(1).max(2000),
    stack:   StackSchema.optional(),
  }),
  z.object({
    mode:    z.literal('edit'),
    message: z.string().min(1).max(2000),
    stack:   StackSchema,                 // required for edit
  }),
])
```

**Bedrock invocation** (REQ-1.1, REQ-1.2):

```ts
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime'

const client = new BedrockRuntimeClient({ region: process.env.AWS_REGION })

function buildSystemPrompt(mode: 'create' | 'edit'): string
// "create": instructs the model to return a single valid JSON object matching StackSchema
// "edit":   instructs the model to return a JSON array of patch objects each with an "inverse" field

function buildUserContent(body: AIRequestBody): string
// mode="create": body.message only
// mode="edit":   body.message + "\n\nCurrent stack JSON:\n" + JSON.stringify(body.stack)
// NEVER includes records (REQ-2.2, REQ-9.5)

async function invokeModel(systemPrompt: string, userContent: string): Promise<string>
// InvokeModelCommand with modelId: process.env.BEDROCK_MODEL_ID
// Returns the raw text content from the model response
```

**Rate limiting** (REQ-1.7): a DynamoDB table (provisioned alongside the Lambda) stores per-token request counts in a sliding window. `checkRateLimit(token: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>` performs a conditional update. If `!allowed`, the handler returns HTTP 429 with a `Retry-After` header and `{ retryAfter: retryAfterSeconds }` in the body.

**Security** (REQ-1.4, REQ-1.5, REQ-9.7): the handler logs `method`, `mode`, and `statusCode` only. It explicitly does NOT log `body.message`, `body.stack`, or the model's response text.

**Error handling** (REQ-1.6, REQ-1.8):
- Zod validation failure → HTTP 400
- Rate limit exceeded → HTTP 429 + `Retry-After` header
- Bedrock `InvokeModelCommand` throws → HTTP 502, `{ error: "AI service unavailable" }`
- Bedrock response body is not parseable JSON → HTTP 502
- All 502 responses include a plain-English message; none include partial JSON (REQ-1.8)

**CORS**: `Access-Control-Allow-Origin: process.env.ALLOWED_ORIGIN`; `Access-Control-Allow-Headers: Content-Type, X-Device-Token`.

---

### DS-CLIENT — AI client (`src/ai/client.ts`)

The API Gateway URL is read from `import.meta.env.VITE_API_URL` — never hard-coded (REQ-2.4, REQ-9.4).

**Error types**:

```ts
export class AIError extends Error {
  constructor(message: string) { super(message) }
}

export class RateLimitError extends AIError {
  constructor(public readonly retryAfterSeconds: number) {
    super(`Rate limited. Retry after ${retryAfterSeconds}s.`)
  }
}
```

**Main function** (REQ-2.1–2.5):

```ts
export async function callAI(
  request: AIRequest,
  deviceToken: string,
): Promise<AIResponse>
```

Steps:
1. Build the request body from `request`. **Explicitly omit** any records, bills, imports, or collection data — only `mode`, `message`, and `stack` are included (REQ-2.2, REQ-9.5).
2. `fetch(import.meta.env.VITE_API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Token': deviceToken }, body: JSON.stringify(body) })` — always HTTPS because the API Gateway URL is an `https://` URL (REQ-2.4).
3. `X-Device-Token` is only set for requests to `import.meta.env.VITE_API_URL` — the header is never added to any other fetch call (REQ-2.5, REQ-7.4).
4. If `response.status === 429`: parse `retryAfter` from the response body; throw `new RateLimitError(retryAfter)` (REQ-6.4).
5. If `!response.ok`: throw `new AIError(await response.text() || 'AI request failed')`.
6. `const raw: unknown = await response.json()` — the parsed value is returned as-is for downstream Zod validation. No `eval`, no `new Function`, no `innerHTML` with this value, no `dangerouslySetInnerHTML` (REQ-9.1, REQ-9.2).
7. On `fetch` throw (network failure): catch and re-throw as `new AIError('Could not reach the AI service. Check your connection.')`.

**Type definitions**:

```ts
export type AIRequest =
  | { mode: 'create'; message: string; stack?: Stack }
  | { mode: 'edit';   message: string; stack:  Stack }

export type AIResponse =
  | { result:  Stack }
  | { patches: PatchWithInverse[] }
```

---

### DS-VAL — Validation and repair (`src/ai/validate.ts`)

No `eval`, no `new Function`, no `innerHTML` with AI output, no `dangerouslySetInnerHTML` anywhere in this file or any file it imports (REQ-9.1, REQ-3.6).

**Types**:

```ts
export class AIValidationError extends Error {
  constructor(
    message: string,
    public readonly zodIssues: z.ZodIssue[],
  ) { super(message) }
}

// A single patch operation extended with its inverse
export type PatchWithInverse = Patch & {
  inverse: Patch
}
```

**Zod schema for a single patch-with-inverse**:

```ts
// PatchWithInverseSchema: a discriminated union over all 7 patch types,
// each arm adding an "inverse" field that is itself a Patch discriminated union.
// Unknown keys are stripped at this level (REQ-3.7).
export const PatchWithInverseSchema: z.ZodType<PatchWithInverse>
```

**Patch array schema** (REQ-3.2):

```ts
export const PatchArraySchema = z.array(PatchWithInverseSchema).min(1).max(50)
```

**Validation functions** (REQ-3.1, REQ-3.2):

```ts
// Validates a create response; throws AIValidationError on failure (REQ-3.1)
export function validateCreateResponse(raw: unknown): Stack {
  const result = StackSchema.strip().safeParse(raw)   // strip unknown keys (REQ-3.7)
  if (!result.success) throw new AIValidationError('Invalid stack from AI', result.error.issues)
  return result.data
}

// Validates an edit response; throws AIValidationError on failure (REQ-3.2)
export function validateEditResponse(raw: unknown): PatchWithInverse[] {
  const result = PatchArraySchema.safeParse(raw)
  if (!result.success) throw new AIValidationError('Invalid patches from AI', result.error.issues)
  return result.data
}
```

**Repair loop** (REQ-3.3, REQ-3.4, REQ-3.5):

```ts
export async function repairLoop(
  raw:         unknown,
  mode:        'create' | 'edit',
  zodError:    z.ZodError,
  originalMsg: string,
  stack:       Stack | undefined,
  deviceToken: string,
): Promise<Stack | PatchWithInverse[]>
```

Steps:
1. Build a repair message: `"Fix this JSON output. Validation error: " + zodError.message`.
2. `callAI({ mode, message: repairMessage, stack }, deviceToken)` — one retry only (REQ-3.3, REQ-3.4).
3. Validate the repair response with the appropriate validator.
4. If validation fails again: throw `AIValidationError` — no further retries (REQ-3.5).
5. The repair call includes the original stack but never any records (REQ-2.2).

**Orchestrator** (ties client + validate + repair together):

```ts
export async function fetchAndValidate(
  request:     AIRequest,
  deviceToken: string,
): Promise<Stack | PatchWithInverse[]>
```

Steps:
1. `const raw = await callAI(request, deviceToken)`.
2. Try the appropriate validator.
3. If `AIValidationError` is thrown, call `repairLoop` once.
4. Return the validated value or re-throw.

---

### DS-PIPE — Patch application pipeline (`src/ai/pipeline.ts`)

**Stub navigation** (needed for smoke-render; reused from card-engine tests):

```ts
const stubNavigation = {
  currentCardId: '',
  goto: (_id: string) => {},
  back: () => {},
  canGoBack: false,
}
```

**`applyAIPatch`** (REQ-4.1–4.5):

```ts
export async function applyAIPatch(
  stackId: string,
  patches: PatchWithInverse[],
  db:      PocketStacksDB,
): Promise<void>
```

Steps (any failure aborts; the existing stack version is never changed — REQ-4.5):
1. `getStack(stackId, db)` → `const working = structuredClone(row.stack)` — deep clone; the live stack is never mutated (REQ-4.1).
2. For each `p` in `patches`: apply `p` (the forward patch) to `working` using `applyPatchToStack(working, p)` from local-data (REQ-4.1).
3. `StackSchema.parse(working)` — if this throws, abort immediately without touching the DB (REQ-4.2).
4. For each `card` of `working.cards`: `renderToStaticMarkup(<CardRenderer card={card} stack={working} navigation={stubNavigation} records={[]} />)` — if any card throws, abort without touching the DB (REQ-4.3). Smoke-render is performed before any DB write, ensuring component crashes cannot corrupt the stored version (REQ-4.3).
5. For each `p` in `patches`: `await applyPatch(stackId, p, p.inverse, db)` from local-data — each patch is saved as a separate `stackVersions` row so each is individually undoable (REQ-4.4).

**`createStackFromAI`** (REQ-4.6):

```ts
export async function createStackFromAI(
  result: Stack,
  db:     PocketStacksDB,
): Promise<string>
```

Steps:
1. `StackSchema.parse(result)` — validate before any write (REQ-4.6, REQ-3.1).
2. Smoke-render all cards (same loop as step 4 above).
3. `const id = nanoid()`.
4. `await saveStack({ id, name: result.name, stack: result, createdAt: new Date().toISOString() }, db)` — initial version via the same version-history mechanism (REQ-4.6).
5. Return `id`.

---

### DS-CHAT — Chat editor UI (`src/ui/ChatEditor.tsx` and `src/ui/ChatMessage.tsx`)

**Types**:

```ts
export interface ChatMessage {
  id:        string    // nanoid
  role:      'user' | 'ai'
  text:      string
  timestamp: number    // Date.now()
}
```

**`ChatEditor` props**:

```ts
export interface ChatEditorProps {
  stackId:    string | null   // null = no stack selected yet (create mode)
  db:         PocketStacksDB
  onCreated?: (stackId: string) => void
  onEdited?:  () => void
}
```

**State**:

```ts
const [messages,    setMessages]    = useState<ChatMessage[]>([])
const [input,       setInput]       = useState('')
const [isListening, setIsListening] = useState(false)
const [isLoading,   setIsLoading]   = useState(false)
const [minimised,   setMinimised]   = useState(false)
const [countdown,   setCountdown]   = useState<number | null>(null)  // 429 countdown
```

**Layout** (REQ-5.1, REQ-5.8, REQ-5.9):

The drawer is a fixed-position element:

```
position: fixed; bottom: 0; left: 0; right: 0;
background: #fff;
border-top: 3px solid #000;    ← REQ-5.8
z-index: 100;
```

- **Collapsed** (`minimised === true`): shows a 44px-tall handle bar with a pixel-font label (`▲ Chat`) and the last message text preview (REQ-5.5). Tapping expands it.
- **Expanded**: shows a scrollable message list (height `40vh`), then the input row.

**Message list** (REQ-5.2, REQ-5.3):
- Each `ChatMessage` rendered by `<ChatMessage>` component in `ChatMessage.tsx`.
- `role === 'user'`: right-aligned, `margin-left: auto`.
- `role === 'ai'`: left-aligned, `margin-right: auto`.
- Both in a `.retro-card` div: `border: 2px solid #000; box-shadow: 3px 3px 0 #000; border-radius: 0`.
- Role label (e.g. "You" / "AI") in `font-family: var(--font-pixel)`.
- Message text in `font-family: var(--font-body); font-size: 1rem` (min 16px — REQ-5.1).

**Loading indicator** (REQ-5.4):
While `isLoading === true`: append a `role='ai'` message with text `"..."` that pulses via CSS animation (three dots that appear/disappear in sequence, 150ms each step, respecting `prefers-reduced-motion`). Send and mic buttons are disabled.

**Input area** (REQ-5.9):

```tsx
<textarea
  value={input}
  onChange={e => setInput(e.target.value)}
  style={{ minHeight: 44 }}
  disabled={isLoading || !isOnline || countdown !== null}
/>
<button className="retro-btn" onClick={handleSend}
  style={{ minHeight: 44 }} disabled={isLoading || !isOnline || countdown !== null}>
  Send
</button>
<MicButton />  {/* only rendered when SpeechRecognition is available — REQ-5.7 */}
```

**Send handler**:
1. Add user message to `messages`.
2. Set `isLoading = true`.
3. `const token = await getOrCreateDeviceToken(db)`.
4. `await withOnlineGuard(() => fetchAndValidate({ mode: stackId ? 'edit' : 'create', message: input, stack: ... }, token))`.
5. For edit: `await applyAIPatch(stackId!, patches, db)`.
6. For create: `const newId = await createStackFromAI(result, db)`.
7. Add AI confirmation message: "Applied N patches." or "Created your stack." (REQ-5.10, REQ-5.11).
8. On `AIValidationError` or `AIError`: add AI error message with plain English text — never raw Zod issue strings (REQ-5.11).
9. Set `isLoading = false`.

**DS-VOICE — Voice input** (REQ-5.6, REQ-5.7):

```ts
const SpeechRecognitionAPI =
  (window as Window & { SpeechRecognition?: typeof SpeechRecognition; webkitSpeechRecognition?: typeof SpeechRecognition })
    .SpeechRecognition ?? (window as Window & { webkitSpeechRecognition?: typeof SpeechRecognition }).webkitSpeechRecognition
```

- If `SpeechRecognitionAPI` is `undefined`, the mic button is not rendered; a plain `<textarea>` is always present as the fallback (REQ-5.7).
- On mic tap: `recognition.start()`; set `isListening = true`. Each `onresult` event fills `input` with the interim/final transcript.
- `recognition.onend` and `recognition.onerror`: set `isListening = false`.
- Mic button: `className="retro-btn"` with `background: isListening ? '#000' : '#fff'; color: isListening ? '#fff' : '#000'` (inverted when active — retro style guide, REQ-5.9).
- Mic button disabled when `!isOnline` (REQ-6.1).

**Rate-limit countdown** (REQ-6.4, REQ-6.5): when `countdown` is non-null, show an AI message bubble: `"Please wait N seconds before sending."` and tick the counter down with `setInterval`. When countdown reaches 0, re-enable send (REQ-6.4).

**Card navigation persistence** (REQ-5.5): because `ChatEditor` is mounted at the app-shell level (not inside `StackRenderer`), the drawer and its message history survive card navigation. `ChatEditor` receives `stackId` as a prop and passes it on each AI call.

**Retro style checklist** (REQ-5.8, REQ-5.9):
- Drawer top border: `3px solid #000`.
- Pixel font (`var(--font-pixel)`) for role labels, header, and all buttons.
- Body font (`var(--font-body)`) for message text, minimum 16px.
- All tap targets ≥ 44px.
- `.retro-card` class on each message bubble.

---

### DS-OFFLINE — Offline and failure guard (`src/ai/guard.ts`)

```ts
export class OfflineError extends Error {
  constructor() { super('AI editing paused — offline.') }
}

export async function withOnlineGuard<T>(fn: () => Promise<T>): Promise<T> {
  if (!navigator.onLine) throw new OfflineError()
  return fn()
}

export async function withRateLimitGuard<T>(
  fn:     () => Promise<T>,
  onWait: (seconds: number) => void,
): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof RateLimitError) {
      onWait(err.retryAfterSeconds)
      await sleep(err.retryAfterSeconds * 1000)
      return fn()   // one retry after the wait; any subsequent RateLimitError propagates
    }
    throw err
  }
}
```

**Failure invariant**: if `applyAIPatch` or `createStackFromAI` throws at any step before all `applyPatch` calls, the DB is not modified. This is guaranteed structurally by DS-PIPE: the smoke-render and schema validation happen before the first `await applyPatch(...)` call (REQ-6.3).

**Offline indicator** (REQ-6.6): `<OfflineBadge>` from local-data is already present in the app shell. No additional UI is needed here; DS-CHAT disables the input controls separately to give context-specific feedback.

---

### DS-TOKEN — Device token (`src/ai/deviceToken.ts`)

```ts
const DEVICE_TOKEN_KEY = 'deviceToken'
const UUID_V4_RE       = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function getOrCreateDeviceToken(db: PocketStacksDB): Promise<string> {
  const stored = await getSetting(DEVICE_TOKEN_KEY, db)
  if (stored && UUID_V4_RE.test(stored)) return stored   // valid existing token (REQ-7.2)
  // absent or corrupted → regenerate (REQ-7.6)
  const token = crypto.randomUUID()
  await setSetting(DEVICE_TOKEN_KEY, token, db)
  return token
}
```

Guarantees (REQ-7.1–7.6):
- `crypto.randomUUID()` generates a UUID v4 — no third-party UUID library needed.
- Generated exactly once per device; reused on every subsequent call (REQ-7.1, REQ-7.2).
- If the stored value fails the UUID v4 regex, a fresh token is generated and stored (REQ-7.6).
- The token is passed only to `callAI` as the `X-Device-Token` header, which only sends it to `import.meta.env.VITE_API_URL` (REQ-7.4).
- It is never logged client-side, never sent to any analytics or third-party service (REQ-7.5).

---

## Data Models

### Request and response shapes

| Shape | Direction | Fields |
|---|---|---|
| `AIRequestBody` | Client → Lambda | `mode`, `message`, `stack?` — no records |
| `CreateResponse` | Lambda → Client | `{ result: Stack }` |
| `EditResponse` | Lambda → Client | `{ patches: PatchWithInverse[] }` |
| `PatchWithInverse` | Client-side type | All fields of a `Patch` arm plus `inverse: Patch` |

### Settings table usage (this spec)

| Key | Value | Purpose |
|---|---|---|
| `deviceToken` | UUID v4 string | Anonymous per-device rate-limit identifier (REQ-7.1) |

### Version history rows created by this spec

Each AI-driven edit calls `applyPatch(stackId, patch, inversePatch, db)` once per patch in the array (REQ-4.4). Each call inserts one `StackVersionRow` with `patch` and `inversePatch`. This integrates seamlessly with the undo/redo mechanism defined in the local-data spec.

### No new IndexedDB tables

The ai-builder spec introduces no new tables. It uses the `settings` and `stackVersions` tables defined in the local-data spec.

---

## Correctness Properties


*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Patch-inverse identity

*For any* valid `Stack` and any structurally valid `(patch, inversePatch)` pair applicable to that stack, applying the patch and then applying the inverse patch SHALL produce a stack that is deeply equal to the original stack.

**Validates: Requirements 8.1, 4.1**

### Property 2: Malicious JSON always rejected by create validation

*For any* value that is not a structurally valid `StackSchema` JSON object (including random strings, structurally invalid JSON, objects with wrong field types, objects missing required fields, `null`, `undefined`, and plain `{}`), calling `validateCreateResponse(raw)` SHALL throw and SHALL NOT return a `Stack`.

**Validates: Requirements 8.2, 3.1, 3.6**

### Property 3: Malicious JSON always rejected by edit validation

*For any* value that is not a structurally valid array of `PatchWithInverse` objects, calling `validateEditResponse(raw)` SHALL throw and SHALL NOT return a patch array.

**Validates: Requirements 8.3, 3.2, 3.6**

### Property 4: Unknown keys are stripped on validation

*For any* valid `Stack` with arbitrary additional unknown keys injected at any object level, calling `validateCreateResponse(raw)` SHALL return a `Stack` whose JSON serialisation is deeply equal to the original stack with no extra keys present.

**Validates: Requirements 3.7**

### Property 5: Device token reuse for valid tokens

*For any* UUID v4 string stored in the settings table under `"deviceToken"`, calling `getOrCreateDeviceToken(db)` SHALL return that same string without generating a new one or overwriting the stored value.

**Validates: Requirements 7.2, 7.6**

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| Zod validation on Lambda request body fails | HTTP 400; body: `{ error: "Invalid request body" }` (REQ-1.1, 1.2) |
| Bedrock `InvokeModelCommand` throws or times out | HTTP 502; body: `{ error: "AI service unavailable" }` — no partial JSON (REQ-1.8) |
| Rate limit exceeded | HTTP 429; `Retry-After` header; body: `{ retryAfter: N }` (REQ-1.7) |
| `fetch` network failure in `callAI` | Throw `AIError("Could not reach the AI service. Check your connection.")` (DS-CLIENT) |
| Lambda returns non-200 | Throw `AIError` with the response text (DS-CLIENT) |
| Lambda returns 429 | Throw `RateLimitError(retryAfterSeconds)` (REQ-6.4) |
| `validateCreateResponse` fails | Throw `AIValidationError`; trigger repair loop (REQ-3.3) |
| `validateEditResponse` fails | Throw `AIValidationError`; trigger repair loop (REQ-3.4) |
| Repair response also fails validation | Throw `AIValidationError`; no DB write; show plain-English error in chat drawer (REQ-3.5) |
| `applyAIPatch` StackSchema validation fails after applying patches | Abort; existing stack row unchanged; throw (REQ-4.2, 4.5) |
| `applyAIPatch` smoke-render throws for any card | Abort; no DB write; throw (REQ-4.3, 4.5) |
| Device is offline when send is pressed | `withOnlineGuard` throws `OfflineError`; chat shows "AI editing paused — offline." (REQ-6.1) |
| Device token corrupted in settings table | `getOrCreateDeviceToken` regenerates and overwrites (REQ-7.6) |

All errors shown in the chat drawer use plain English. Raw Zod issue arrays are never rendered to the user (REQ-5.11). Error details are logged to `console.error` only.

---

## Testing Strategy

PBT is applicable to this feature. The core logic (patch application, Zod validation, device token re-validation) consists of pure or near-pure functions with large input spaces where many iterations add genuine value.

### Property-based tests (`src/ai/ai.test.ts`)

The property-based testing library is **fast-check** (already in `devDependencies`). Each property runs a minimum of 100 iterations (REQ-8.4, REQ-8.5).

**`patchArbitrary`** (REQ-8.6): generates `{ patch: Patch, inversePatch: Patch }` pairs for all 7 supported operations using `fc.oneof`. Each arm generates structurally valid fields drawn from arbitraries consistent with `stackArbitrary`. The generator is **constructive** — it builds valid pairs directly rather than filtering, which satisfies REQ-8.6's requirement that the malicious generator not filter valid schemas.

**`maliciousJsonArbitrary`** (REQ-8.6):

```ts
const maliciousJsonArbitrary = fc.oneof(
  fc.string(),                                                    // random strings
  fc.constant(null),
  fc.constant(undefined),
  fc.constant({}),
  fc.record({ name: fc.integer() }),                             // wrong field type
  fc.record({ cards: fc.string() }),                             // wrong type
  fc.jsonValue().filter(v => typeof v !== 'object' || v === null), // non-objects
)
```

**Property 1 — patch-inverse identity** (50 runs, REQ-8.4):

```ts
// Feature: ai-builder, Property 1: Patch-inverse identity
fc.assert(
  fc.property(fc.tuple(stackArbitrary, patchArbitrary), ([stack, { patch, inversePatch }]) => {
    const copy = structuredClone(stack)
    const afterPatch    = applyPatchToStack(copy, patch)
    const afterInverse  = applyPatchToStack(structuredClone(afterPatch), inversePatch)
    expect(afterInverse).toEqual(stack)
  }),
  { numRuns: 50 }
)
```

No DB instance is needed for this property — `applyPatchToStack` is a pure function imported from local-data.

**Property 2 — create validation rejects malicious JSON** (100 runs, REQ-8.5):

```ts
// Feature: ai-builder, Property 2: Malicious JSON always rejected by create validation
fc.assert(
  fc.property(maliciousJsonArbitrary, raw => {
    expect(() => validateCreateResponse(raw)).toThrow()
  }),
  { numRuns: 100 }
)
```

**Property 3 — edit validation rejects malicious JSON** (100 runs, REQ-8.5):

```ts
// Feature: ai-builder, Property 3: Malicious JSON always rejected by edit validation
fc.assert(
  fc.property(maliciousJsonArbitrary, raw => {
    expect(() => validateEditResponse(raw)).toThrow()
  }),
  { numRuns: 100 }
)
```

**Property 4 — unknown key stripping**:

```ts
// Feature: ai-builder, Property 4: Unknown keys are stripped on validation
fc.assert(
  fc.property(
    stackArbitrary,
    fc.dictionary(fc.string({ minLength: 1, maxLength: 20 }), fc.jsonValue()),
    (stack, extraKeys) => {
      const polluted = { ...stack, ...extraKeys }
      const result = validateCreateResponse(polluted)
      // Result must be deeply equal to the original stack (no extra keys)
      expect(result).toEqual(stack)
    },
  ),
  { numRuns: 100 }
)
```

**Property 5 — device token reuse** (uses `fake-indexeddb`):

```ts
// Feature: ai-builder, Property 5: Device token reuse for valid tokens
fc.assert(
  fc.property(
    fc.string({ minLength: 36, maxLength: 36 }).filter(s => UUID_V4_RE.test(s)),
    async (token) => {
      const db = new PocketStacksDB()
      await setSetting('deviceToken', token, db)
      const result = await getOrCreateDeviceToken(db)
      expect(result).toBe(token)
    },
  ),
  { numRuns: 100 }
)
```

### Unit tests

- `callAI` sends `mode`, `message`, `stack` in the request body and nothing else (REQ-2.1, 2.2).
- `callAI` sets `X-Device-Token` header with the provided token (REQ-2.3).
- `callAI` on 429 response throws `RateLimitError` with the correct `retryAfterSeconds` (REQ-6.4).
- `callAI` on network failure throws `AIError` with a user-friendly message.
- `repairLoop` calls `callAI` exactly once and returns the repaired value on success (REQ-3.3).
- `repairLoop` throws `AIValidationError` if the repair response is also invalid (REQ-3.5).
- `applyAIPatch` does not call `applyPatch` when `StackSchema.parse` fails (REQ-4.2, 4.5).
- `applyAIPatch` does not call `applyPatch` when smoke-render throws (REQ-4.3, 4.5).
- `applyAIPatch` calls `applyPatch` once per patch when all checks pass (REQ-4.4).
- `getOrCreateDeviceToken` generates a UUID v4 when no token is stored (REQ-7.1).
- `getOrCreateDeviceToken` regenerates when stored value fails UUID v4 regex (REQ-7.6).
- `withOnlineGuard` throws `OfflineError` without calling `fn` when `navigator.onLine === false` (REQ-6.1).

### Integration tests

- Lambda handler returns HTTP 200 with `{ result: Stack }` for a valid create request (mocked Bedrock).
- Lambda handler returns HTTP 200 with `{ patches: PatchWithInverse[] }` for a valid edit request (mocked Bedrock).
- Lambda handler returns HTTP 429 with `Retry-After` header when rate limit is exceeded (mocked DynamoDB).
- Lambda handler returns HTTP 502 when Bedrock `InvokeModelCommand` throws (mocked SDK).
- Lambda handler rejects a request missing `stack` on mode `"edit"` with HTTP 400.

---

### DS-TST — Property tests summary (`src/ai/ai.test.ts`)

| Property | Arbitrary | Runs | Validates |
|---|---|---|---|
| Patch-inverse identity | `fc.tuple(stackArbitrary, patchArbitrary)` | 50 | REQ-8.1, 4.1 |
| Create validation rejects malicious JSON | `maliciousJsonArbitrary` | 100 | REQ-8.2, 3.1, 3.6 |
| Edit validation rejects malicious JSON | `maliciousJsonArbitrary` | 100 | REQ-8.3, 3.2, 3.6 |
| Unknown keys stripped on validation | `fc.tuple(stackArbitrary, fc.dictionary(...))` | 100 | REQ-3.7 |
| Device token reuse for valid tokens | UUID v4 string filter | 100 | REQ-7.2, 7.6 |

`stackArbitrary` is imported from `src/engine/engine.test.ts` (defined in the card-engine spec). `applyPatchToStack` is imported from `src/data/versionHistory.ts` (defined in the local-data spec). `fake-indexeddb` is used for the device token property test.

---

## File Map

```
infra/
  handler.ts          ← Lambda entry point (POST /ai; create + edit routing)
  types.ts            ← AIRequestBody, AIResponseBody, PatchWithInverse (shared types)
  package.json        ← Lambda dependencies (@aws-sdk/client-bedrock-runtime, zod, esbuild)
  tsconfig.json       ← TypeScript config for Lambda (Node 22 target)

src/
  ai/
    client.ts         ← callAI, AIRequest, AIResponse, AIError, RateLimitError
    validate.ts       ← validateCreateResponse, validateEditResponse, repairLoop,
                        fetchAndValidate, AIValidationError, PatchWithInverse,
                        PatchWithInverseSchema, PatchArraySchema
    pipeline.ts       ← applyAIPatch, createStackFromAI, stubNavigation
    guard.ts          ← withOnlineGuard, withRateLimitGuard, OfflineError
    deviceToken.ts    ← getOrCreateDeviceToken, UUID_V4_RE
    ai.test.ts        ← property tests (fast-check, fake-indexeddb)
  ui/
    ChatEditor.tsx    ← persistent bottom drawer, voice input, online guard, 429 countdown
    ChatMessage.tsx   ← single message bubble (retro-card, role label, body text)
```
