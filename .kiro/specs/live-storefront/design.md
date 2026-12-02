# Design: live-storefront

## Overview

Live Storefront adds one deliberate exception to the "everything stays on the device" rule. An owner can publish a `Storefront` (shop details and up to 50 products) to a small AWS backend, share a link and QR code, and let customers order without installing anything. The owner's device stays authoritative for everything else. Stacks, records, bills, backups, version history and AI prompts never leave it.

The feature has five layers:

1. **Schema layer** (`src/schema/`): adds `Storefront` and `Product` to the `Stack` shape, increases `schemaVersion` by one, and adds the matching migration. The AI builder can emit a `Storefront` in create responses and `Storefront` patches in edit responses, each with an inverse.
2. **Client layer** (`src/storefront/`): the publisher, the publication store (slug and Owner_Token), the orders poller, the order importer, the home dashboard, and an HTTP client shared by production and local-dev modes.
3. **Customer UI layer** (`src/storefront/customerPage/`): the mobile customer page, cart, checkout and tracking page, styled only through CSS custom properties selected by `themeId`.
4. **Server layer** (`infra/`): one AWS SAM template, one Lambda (Node 22) behind one HTTP API, one on-demand DynamoDB table with TTL. The existing AI handler in `infra/handler.ts` is reused for the AI route. It calls the Google Gemini REST API with `fetch` (no SDK) and asks for JSON output. `GEMINI_API_KEY` and `GEMINI_MODEL_ID` come from environment variables. A Gemini rate-limit response (HTTP 429) becomes a 429 `ai_rate_limited` response that the app shows as a friendly message. In `npm run dev`, a Vite middleware serves `/api/ai` with the same handler and reads `infra/.env`.
5. **Local dev layer** (`src/storefront/localDevApi.ts`): an implementation of the same contract whose state lives in `localStorage`, with `BroadcastChannel` used only for change notices.

All layers share one Zod contract (`src/storefront/api/contract.ts`) and one body of pure server logic (`src/storefront/server/`). The browser client, the Lambda and the local-dev API therefore validate and decide identically.

Nothing in this design is implemented. It specifies modules, types, schemas and behavior for the task phase.

### Research summary and sources

- **Web Crypto in Node 22.** `globalThis.crypto` (`subtle.digest`, `getRandomValues`, `randomUUID`) exists in browsers and in the Node 22 Lambda runtime with the same API. `crypto.subtle` is asynchronous, so every token function returns a `Promise`. There is no synchronous SHA-256 in Web Crypto, and `crypto.subtle` has no `timingSafeEqual`, so the constant-time comparison is a small hand-written XOR loop over equal-length hex strings. See [MDN SubtleCrypto.digest](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest).
- **DynamoDB transactions.** `TransactWriteItems` is all-or-nothing. When a `ConditionExpression` fails, the call throws `TransactionCanceledException` and `CancellationReasons[i].Code` is `ConditionalCheckFailed` for the failing item. See [TransactWriteItems API](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html).
- **Conditional updates.** `UpdateItem` with `ConditionExpression` throws `ConditionalCheckFailedException` and can return the old item with `ReturnValuesOnConditionCheckFailure: ALL_OLD`. See [DynamoDB condition expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html).
- **CSP in a meta tag.** `<meta http-equiv="Content-Security-Policy">` supports `script-src`, `style-src`, `connect-src` and `img-src` (but not `frame-ancestors`). See [MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP).
- **HTTP API throttling.** Route and stage throttling are set through `DefaultRouteSettings` (`ThrottlingBurstLimit`, `ThrottlingRateLimit`). API Gateway allows 10 MB bodies, so the 100 KB and 16 KB limits are enforced in the Lambda.

---

## Architecture

```mermaid
flowchart TB
    subgraph Device["Owner's device (Pocket Stacks App)"]
        AIB[AI_Builder] -->|Storefront + patches| STK[Stack w/ Storefront]
        STK --> PUB[Publisher]
        PUB -->|publish/update/unpublish| HTTP[storefrontClient.ts]
        PUB --> PSTORE[(publications table: slug + Owner_Token, IndexedDB)]
        INBOX[Orders_Inbox] --> POLL[Orders_Poller]
        POLL -->|poll every 5s..5min| HTTP
        POLL --> IMP[Order_Importer]
        IMP -->|Local_Records| DEX[(IndexedDB / Dexie)]
        DASH[Home_Dashboard] --> DEX
    end

    HTTP -->|prod build| API[Storefront_API\nHTTP API Gateway]
    HTTP -->|dev build only| LDEV[Local_Dev_API\nlocalStorage + BroadcastChannel notices]

    API --> LAM[Lambda, Node 22]
    LAM --> DDB[(DynamoDB OrderStoreTable\non-demand, TTL 90d)]
    LAM -->|AI route only, fetch| BR[Google Gemini REST API]

    subgraph CustomerDevice["Customer's browser, no install, no login"]
        LINK[Public_Link ?s=slug] --> CP[Customer_Page]
        CP -->|browse, cart, checkout| HTTP2[storefrontClient.ts]
        CP --> TP[Tracking_Page]
        TP -->|poll status| HTTP2
        THEME[themes.ts: CSS_Variables by themeId] --> CP
    end

    HTTP2 --> API
    HTTP2 -.dev.-> LDEV
```

### Why one Lambda, one table

`infra/handler.ts` already serves the AI route. The SAM template adds the storefront routes to the same Lambda package (a new `infra/storefrontHandler.ts` composed into one entry that dispatches by path). That gives one deployable unit, one IAM role limited to what the code uses, and one log group that never receives customer data (Requirements 9.7, 9.9, 9.12, 9.13). A single DynamoDB table with `pk`/`sk` keys holds storefronts, orders, idempotency items and counters (Requirements 9.3, 9.15).

### Request flow: publish

1. The owner taps Publish. `buildPublishSummary` shows shop name, tagline, WhatsApp number, currency and every product, and states that Local_Records are not published and that the WhatsApp number becomes visible (Requirements 2.1 to 2.3). Nothing is sent before confirmation (Requirement 2.5).
2. On confirm, `storefrontClient.publish(storefront)` POSTs only the `Storefront` sub-tree to `/storefronts` (Requirement 2.13). Updates use `PUT /storefronts/:slug` with the Owner_Token.
3. The server validates the body (at most 100 KB), checks the per-IP publish limit, generates the slug and an Owner_Token, stores only the Token_Hash, and returns `{ slug, ownerToken, publicUrl }` once.
4. The client validates the response, stores slug and token in the `publications` IndexedDB table, and shows the link, QR code and share options (Requirements 2.8, 2.9, 3.2).

### Request flow: order

1. The customer page loads `GET /storefronts/:slug` (public).
2. The customer builds a Cart, fills the checkout form and taps Place Order. The page generates `clientRequestId = crypto.randomUUID()` once per order attempt and reuses it on retries (Requirement 4.9). The body (at most 16 KB) holds ids and quantities, never prices.
3. The server prices the order from the stored storefront, then runs the Order_Transaction (see "Order creation and idempotency"). It returns the order (Requirements 5.1 to 5.4, 5.10 to 5.12).
4. The page stores the `orderId` in `localStorage` and opens the Tracking_Page (Requirements 4.10, 4.15).
5. The owner's `Orders_Poller` picks up the order within its interval and `Order_Importer` writes `Local_Records` tagged with `orderId` (Requirements 7.1, 7.2).

### Order creation and idempotency

`clientRequestId` is a random v4 UUID validated with `z.uuid()` (Requirements 4.9, 5.9, 5.14). It is the only proof of the original request: a retry returns the existing order including customer name, phone, address and note (Requirement 5.15). Because of that, the id must be unguessable. The client MUST generate it with `crypto.randomUUID()` (122 random bits), never from a counter, timestamp or cart contents. The server rejects anything that is not a UUID. Idempotency items are scoped per slug, so an id cannot read another shop's orders.

Server steps in `createOrder(slug, request)`:

1. Validate the body with `OrderCreateRequestSchema`, check the 16 KB limit and both order rate limits.
2. Load the storefront, run `priceOrder`.
3. Generate `orderId` from 16 random bytes (`crypto.getRandomValues`, base64url, 22 characters, Requirement 4.11).
4. Run one `TransactWriteItems` with two `Put` operations:
   - Order item `pk=SHOP#<slug>, sk=ORDER#<orderId>` with `ConditionExpression: attribute_not_exists(pk)`.
   - Idempotency_Item `pk=SHOP#<slug>, sk=IDEMP#<clientRequestId>` holding `orderId`, with `ConditionExpression: attribute_not_exists(pk)`.
5. If the transaction throws `TransactionCanceledException` (lost race or retry), `GetItem` the Idempotency_Item, then `GetItem` the order it points to, and return that order with its customer details (Requirement 5.18). No second order is created. If the Idempotency_Item cannot be read (for example the cancellation had another cause), the error is surfaced as a 500 with a code only.
6. A retry that arrives after the first request finished takes the same path: the transaction is cancelled by the conditions, so no pre-read is required. An optional `GetItem` on the Idempotency_Item before the transaction is a latency optimisation, not a correctness mechanism.

The response is `201` for a new order and `200` for an existing one, with the same body shape.

---

## Components and Interfaces

### `src/schema/stack.ts`: Storefront and Product schemas (modification)

`schemaVersion` increases by one from its current value N (this design assumes N = 1, so the new value is 2). `Storefront` is optional on `Stack`, so stacks without a shop are unaffected (Requirement 1.10).

```ts
export const ProductSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(500),
  description: z.string().max(500),
  priceMinorUnits: z.number().int().min(0),      // Requirements 1.2, 1.5
  category: z.string().min(1).max(500),
  emoji: z.string().max(16).optional(),           // Requirement 1.3: up to 16 characters
  available: z.boolean(),
})

export const StorefrontSchema = z
  .object({
    shopName: z.string().min(1).max(500),
    tagline: z.string().max(500).optional(),
    themeId: z.string().min(1).max(100),
    currency: z.string().length(3),
    whatsapp: z.string().max(20),
    products: z.array(ProductSchema).max(50),     // Requirement 1.4
  })
  .refine(
    (sf) => new Set(sf.products.map((p) => p.id)).size === sf.products.length,
    { message: 'Duplicate product id' },          // Requirement 1.6
  )
```

Zod's default object behavior strips unknown keys from `Storefront` and `Product` (Requirement 1.7). Every string other than `emoji` is limited to 500 characters or fewer (`id`, `themeId` and `whatsapp` use tighter limits). `emoji` is counted in UTF-16 code units by `z.string().max(16)`, which allows several emoji sequences.

### `src/schema/migrations.ts`: migration (addition)

```ts
/** vN -> vN+1: adds the optional `storefront` field. Never touches cards, collections, questions or settings. */
export function migrateStorefrontAdd(raw: unknown): unknown
// CURRENT_SCHEMA_VERSION = N + 1; MIGRATIONS[N] = migrateStorefrontAdd (keyed by from-version)
```

A stack without a storefront migrates to a valid stack without a storefront (Requirements 1.9, 1.10, 1.11).

### `src/ai/`: Storefront-aware create and edit (modification)

`buildSystemPrompt('create')` gains one line describing the optional `storefront` field and the `Product` shape. The AI builder keeps sending only the user's words and the stack structure (Requirement 1.14). Create and edit responses are validated with `StackSchema` and the patch schema, so the `storefront` field and patches are covered by the same validation (Requirement 1.12). The `Patch` union in `src/data/db.ts` gains:

```ts
  | { type: 'setStorefront'; storefront: Storefront | undefined; previous: Storefront | undefined }
  | { type: 'updateProduct'; productId: string; product: Product; previous: Product }
```

Each patch carries its own inverse data, matching `updateComponent` and `setFormula`, so Undo restores the previous Stack exactly (Requirement 1.13). The AI-not-configured and daily-cap messages (Requirement 12) stay on the existing `src/ai/client.ts` path and are listed under Error Handling.

### `src/storefront/api/contract.ts`: shared Zod contract

```ts
import { z } from 'zod'
import { StorefrontSchema } from '../../schema/stack'

export const SlugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]{6}$/).max(80)
export const OrderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/)   // >= 16 random bytes as base64url
export const ClientRequestIdSchema = z.uuid()                              // Requirements 5.9, 5.14

export const PublishRequestSchema = z.object({ storefront: StorefrontSchema })
export const PublishResponseSchema = z.object({
  slug: SlugSchema,
  ownerToken: z.string().min(43),     // 32 bytes as base64url = 43 chars
  publicUrl: z.string().url(),
})
export const UpdateRequestSchema = z.object({ storefront: StorefrontSchema })
export const UpdateResponseSchema = z.object({ slug: SlugSchema })

export const PublicStorefrontResponseSchema = z.object({
  slug: SlugSchema,
  storefront: StorefrontSchema,
  closed: z.boolean(),                // true after unpublish (Requirement 2.11)
})

export const CartLineSchema = z.object({
  productId: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(99),                               // Requirement 5.7
})
export const OrderCreateRequestSchema = z.object({
  clientRequestId: ClientRequestIdSchema,
  customerName: z.string().min(1).max(200),
  phone: z.string().min(5).max(20),
  address: z.string().max(500).optional(),
  note: z.string().max(500).optional(),
  lines: z.array(CartLineSchema).min(1).max(50),                           // Requirement 5.8
})

export const ORDER_STATUSES = ['new', 'accepted', 'ready', 'delivered', 'cancelled'] as const
export const OrderStatusSchema = z.enum(ORDER_STATUSES)

export const OrderLineResultSchema = z.object({
  productId: z.string(), name: z.string(), quantity: z.number().int(),
  unitPriceMinorUnits: z.number().int(), lineTotalMinorUnits: z.number().int(),
})
export const OrderSchema = z.object({
  orderId: OrderIdSchema, slug: SlugSchema, status: OrderStatusSchema,
  customerName: z.string(), phone: z.string(),
  address: z.string().optional(), note: z.string().optional(),
  lines: z.array(OrderLineResultSchema).min(1),
  totalMinorUnits: z.number().int().min(0),
  currency: z.string().length(3),
  createdAt: z.string(), updatedAt: z.string(),
})

export const StatusUpdateRequestSchema = z.object({ status: OrderStatusSchema })
/** Returned with HTTP 409 when the conditional status write fails (Requirement 6.19). */
export const ConflictResponseSchema = z.object({ error: z.literal('conflict'), order: OrderSchema })

export const OrdersPollResponseSchema = z.object({
  orders: z.array(OrderSchema),
  serverTime: z.string(),
})
export const ErrorResponseSchema = z.object({
  error: z.string(),                                   // stable code, e.g. 'validation', 'rate_limited'
  fields: z.array(z.string()).optional(),              // field names only, never submitted values (Requirement 10.5)
  productId: z.string().optional(),                    // unavailable product (Requirement 5.6)
})

/** Body-size limits in bytes, enforced in the Lambda and the Local_Dev_API (Requirements 9.18, 9.19, 10.4). */
export const BODY_LIMITS = {
  publish: 100 * 1024,        // POST /storefronts and PUT /storefronts/:slug
  orderCreate: 16 * 1024,     // POST /storefronts/:slug/orders
  statusUpdate: 1024,         // PATCH order status
  other: 1024,                // DELETE and any other route with a body
} as const
```

All request bodies, path parameters and query parameters are parsed with these schemas before use, and every response is parsed before sending and on receipt (Requirements 10.1 to 10.3, 10.6).

### `src/storefront/server/token.ts`: Token_Module (async Web Crypto only)

Runs unchanged in the browser, the Lambda and the Local_Dev_API. It uses only `globalThis.crypto`. Nothing under `src/` imports `node:crypto` or `crypto` (Requirement 3.13), and the module has no Node `Buffer` dependency (it uses `btoa`/`TextEncoder`).

```ts
/** >= 32 random bytes from crypto.getRandomValues, base64url encoded (43 chars). */
export function generateOwnerToken(): Promise<string>

/** SHA-256 of the UTF-8 token via crypto.subtle.digest, lowercase hex. */
export function hashToken(token: string): Promise<string>

/** Hashes `presented`, then compares with `storedHash` in constant time. Resolves false for any missing or malformed input. */
export function verifyToken(presented: string | undefined, storedHash: string): Promise<boolean>

/** Constant-time comparison of two equal-length hex strings (XOR accumulator, no early exit). Exported for tests. */
export function constantTimeEqualHex(a: string, b: string): boolean
```

`verifyToken` always hashes before comparing, so the compared strings have equal length and the work done does not depend on where they differ (Requirements 3.5, 3.12). Callers `await` it, so Owner_Endpoint handlers are `async` end to end. The server stores only `Token_Hash` and never logs the token or the hash (Requirements 3.3, 3.11).

### `src/storefront/api/storefrontClient.ts`: HTTP client

```ts
export class StorefrontApiError extends Error { constructor(message: string, readonly status: number) }
export class UnauthorizedError extends StorefrontApiError {}      // Requirements 3.6, 6.17
export class ShopNotFoundError extends StorefrontApiError {}
export class RateLimitedError extends StorefrontApiError {}       // Requirements 9.10, 9.17
export class PayloadTooLargeError extends StorefrontApiError {}   // Requirements 9.18, 9.19
export class ConflictError extends StorefrontApiError { constructor(readonly order: Order) }  // Requirement 6.19

export async function publish(storefront: Storefront): Promise<PublishResponse>
export async function updateStorefront(slug: string, ownerToken: string, storefront: Storefront): Promise<{ slug: string }>
export async function unpublish(slug: string, ownerToken: string): Promise<void>
export async function fetchPublicStorefront(slug: string): Promise<{ storefront: Storefront; closed: boolean }>
export async function createOrder(slug: string, request: OrderCreateRequest): Promise<Order>
export async function fetchOrder(slug: string, orderId: string): Promise<Order>
export async function pollOrders(slug: string, ownerToken: string, since?: string): Promise<OrdersPollResponse>
export async function updateOrderStatus(slug: string, ownerToken: string, orderId: string, status: OrderStatus): Promise<Order>  // throws ConflictError on 409
```

Production builds bind the client to the HTTP API URL from `VITE_STOREFRONT_API_URL`. Dev builds with `VITE_LOCAL_DEV=1` bind it to `localDevApi`. The binding is a statically analyzable `import.meta.env.VITE_LOCAL_DEV` branch with a dynamic import, so the bundler removes `localDevApi` from production output (Requirements 11.1, 11.6). A build check greps `dist/` for the local-dev marker string `LOCAL_DEV_BANNER_TEXT`.

### `src/storefront/publicationStore.ts`: slug and Owner_Token storage

Slug and Owner_Token are not part of the `Stack` JSON. They live in a new Dexie table `publications` (`stackId` primary key, `{ slug, ownerToken, publishedAt }`), added through a Dexie version bump. Keeping them out of `Stack` is what keeps them out of share links, forks, version history and AI input by construction (Requirements 3.2, 3.14, 3.15, 1.14).

```ts
export interface Publication { stackId: string; slug: string; ownerToken: string; publishedAt: string }
export const PublicationSchema: z.ZodType<Publication>

export function getPublication(db: PocketStacksDB, stackId: string): Promise<Publication | undefined>
export function savePublication(db: PocketStacksDB, p: Publication): Promise<void>
export function clearPublication(db: PocketStacksDB, stackId: string): Promise<void>
```

### Share links, forks and backups

- **Share links.** `buildShareLink` (existing whatsapp-sharing code) reads the Stack JSON and never reads `publications`. A new pure helper `stripPublishState(stack)` is applied as a defensive step and a test asserts the output contains neither the slug string nor the Owner_Token for any stack with a publication (Requirement 3.14).
- **Forked stacks.** Creating a Forked_Stack from a Share_Link writes the Stack with a new `stackId` and creates no `publications` row, so the fork has no Owner_Token and no slug (Requirement 3.15).
- **Backups.** `createBackup(options)` excludes `publications` unless `options.includeOwnerTokens === true`. The UI sets that only after a warning dialog ("Anyone holding this file can manage your storefront") is confirmed (Requirements 3.8, 3.9). `restoreBackup` validates any `publications` entries with `PublicationSchema` before writing them to IndexedDB (Requirement 3.10).

### `src/storefront/publisher.ts`: publish, update, unpublish

```ts
export function buildPublishSummary(storefront: Storefront): PublishSummary    // pure; Requirements 2.1 to 2.3
export function hasNoAvailableProducts(storefront: Storefront): boolean        // Requirement 2.12
export async function confirmPublish(stack: Stack, db: PocketStacksDB): Promise<{ slug: string; publicUrl: string }>
export async function confirmUpdate(stack: Stack, db: PocketStacksDB): Promise<void>
export async function confirmUnpublish(stack: Stack, db: PocketStacksDB): Promise<void>
```

`confirmPublish` throws `NoAvailableProductsError` before any network call when no product is available. It sends only `stack.storefront` (Requirement 2.13). On success it calls `savePublication`.

### `src/storefront/ordersPoller.ts`: polling with backoff

```ts
export const POLL_INTERVAL_VISIBLE_MS = 5_000       // Requirement 6.11
export const POLL_INTERVAL_HIDDEN_MAX_MS = 300_000  // Requirement 6.12

export interface PollerDeps {
  pollOrders: typeof pollOrders
  onOrders: (orders: Order[]) => void
  onAuthRejected: () => void      // Requirement 6.17
  isOnline: () => boolean
  isVisible: () => boolean
}
export function startOrdersPoller(slug: string, ownerToken: string, deps: PollerDeps): () => void
export function nextPollDelayMs(state: { visible: boolean; online: boolean; consecutiveFailures: number; currentDelayMs: number }): number
```

The poller is started only when a `publications` row exists for the stack, so unpublished stacks make no network request (Requirement 6.18). Visible and online with no failures gives 5000 ms. Hidden or failing doubles the delay up to 300000 ms. Offline gives `Infinity` and resumes on the `online` event. Becoming visible polls immediately and resets to 5000 ms. A failed poll skips `onOrders`, so rendered orders stay (Requirement 6.16). The inbox handles `ConflictError` from `updateOrderStatus` by showing `error.order.status` (Requirement 6.20).

### `src/storefront/orderImporter.ts`: Order_Importer

```ts
export async function importOrders(orders: Order[], stackId: string, db: PocketStacksDB): Promise<void>
export function ensureOrdersCollection(stack: Stack): { stack: Stack; collectionName: string; changed: boolean }
```

Each order is parsed with `OrderSchema` first (Requirement 7.9). Already-imported `orderId`s are skipped (Requirements 7.3, 7.4). Imported rows carry `orderId` and `paid: false` (Requirements 7.2, 7.6), and a cancelled order marks matching rows cancelled so they leave today's sales and the unpaid total (Requirement 7.7). A missing collection is created in a new Stack version (Requirement 7.8).

### `src/storefront/homeDashboard.ts`: Home_Dashboard

```ts
export interface DashboardFigures { newOrderCount: number; todaysSalesMinorUnits: number; unpaidTotalMinorUnits: number }
export function computeDashboardFigures(records: RecordRow[], today: string): DashboardFigures   // no network; Requirement 8.4
export function buildReminderLink(record: RecordRow): string   // wa.me with text; no recipient path when phone is missing (Requirements 8.5 to 8.7)
```

Dashboard tap targets are at least 44 px through the same `--ps-tap-min` token used by the customer page (Requirement 8.8). The app never sends the reminder itself (Requirement 8.6).

### `infra/template.yaml`: SAM template (specification only)

- One `AWS::Serverless::HttpApi`. CORS `AllowOrigins` is the `AppOrigin` parameter only (Requirements 9.5, 9.16). Stage `DefaultRouteSettings` set `ThrottlingRateLimit` and `ThrottlingBurstLimit` (Requirement 9.6).
- One `AWS::Serverless::Function`, `Runtime: nodejs22.x`.
- One `AWS::DynamoDB::Table`, `BillingMode: PAY_PER_REQUEST`, `TimeToLiveSpecification` on attribute `ttl`.
- IAM: `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `Query` on the table ARN (Order creation uses `TransactWriteItems`, which requires `PutItem` permission on the table, so no extra action is granted), and nothing else. Gemini is an outside HTTPS API, so the role holds no AI permission (Requirement 9.7).
- Parameters: `AppOrigin`, `GeminiModelId` (no hard-coded model id, Requirement 9.8) and `GeminiApiKey` (`NoEcho: true`, never committed). Both Gemini values reach the function as the environment variables `GEMINI_MODEL_ID` and `GEMINI_API_KEY`.

### `infra/storefrontHandler.ts`: Lambda routes (specification only)

| Method and path | Auth | Body limit | Rate limit | Purpose |
|---|---|---|---|---|
| `POST /storefronts` | none | 100 KB | per IP (Publish_Rate_Limiter) | Publish, create slug and Owner_Token |
| `PUT /storefronts/:slug` | Owner_Token | 100 KB | none | Update, keep slug |
| `DELETE /storefronts/:slug` | Owner_Token | 1 KB | none | Unpublish |
| `GET /storefronts/:slug` | none | none | none | Public read |
| `POST /storefronts/:slug/orders` | none | 16 KB | per IP and per shop (Order_Rate_Limiter) | Create order, idempotent |
| `GET /storefronts/:slug/orders/:orderId` | none (unguessable id) | none | none | Tracking read |
| `GET /storefronts/:slug/orders` | Owner_Token | none | none | Owner poll (`?since=`) |
| `PATCH /storefronts/:slug/orders/:orderId` | Owner_Token | 1 KB | none | Conditional status update |

The Lambda measures the raw body with `TextEncoder` (after base64 decoding if `isBase64Encoded`) and returns `413 payload_too_large` before parsing JSON. Rate limits increment a counter item with `UpdateItem ... ADD count :one` for the current window and return `429 rate_limited` when the count exceeds the limit. The IP counter key uses a SHA-256 hash of the source IP computed with the Token_Module's digest helper, so raw IPs are not stored. `log()` writes only `{ route, statusCode, count? }` (Requirements 9.12, 9.13).

**Conditional status update.** `PATCH` flow:

1. Verify the Owner_Token (`await verifyToken`). A missing or wrong token returns the same generic `401` whether or not the shop exists (Requirements 3.6, 6.4).
2. Read the order and take `current = order.status`.
3. If `request.status === current`, return `200` with the order, no write (Requirement 6.5).
4. If `isAllowedTransition(current, request.status)` is false, return `409` with `ConflictResponse` containing the current order and write nothing (Requirement 6.2).
5. `UpdateItem` setting `status = :new, updatedAt = :now` with `ConditionExpression: #status = :current` and `ReturnValuesOnConditionCheckFailure: ALL_OLD`.
6. On `ConditionalCheckFailedException` (another change landed between read and write), re-read the order, then return `409` with `ConflictResponse` containing that current order and leave the stored status unchanged (Requirements 6.3, 6.19).

### `src/storefront/localDevApi.ts`: Local_Dev_API

```ts
export const localDevApi: StorefrontApi
export const LOCAL_DEV_BANNER_TEXT = 'Local test data. Not connected to AWS.'
```

- **State** lives in `localStorage` under one key (`pocketstacks.localdev.v1`) as a JSON document of items keyed exactly like the DynamoDB table (`pk`/`sk`). It survives reload and is shared by all same-origin tabs (Requirement 11.3). Every operation reads the document, applies the change through the same pure server logic, and writes it back inside one synchronous section (no `await` between read and write), so a single tab never interleaves operations. Writes from two tabs at the same instant can still race at the browser level. The risk is accepted for a dev-only tool and the `storage` event keeps tabs converging.
- **BroadcastChannel** (`pocketstacks-localdev`) carries only a `{ changedAt }` notice after a write. Receivers re-read `localStorage` and never trust the message payload as state (Requirement 11.7).
- **Parity.** `localDevApi` calls the same functions as the Lambda: `priceOrder`, `isAllowedTransition`, token functions, `BODY_LIMITS` checks, the idempotency rules and the conditional status check. Only the storage adapter differs (`LocalStorageAdapter` instead of `DdbAdapter`). A `MemoryAdapter` is used in unit and property tests. All three implement `OrderStoreAdapter`, whose methods are `async` and expose `transactCreateOrder` (with `attribute_not_exists` semantics) and `conditionalUpdateStatus` (with expected-status semantics), so the race behavior is the same everywhere (Requirement 11.2).
- **Label.** The publisher and customer page show `LOCAL_DEV_BANNER_TEXT` whenever local mode is enabled (Requirement 11.5).
- **Two-tab flow.** Publish in tab A, open `?s=<slug>` in tab B, order in tab B, tab A's poller sees it, status changes made in A appear in B's tracking page via its own poll plus a channel notice (Requirement 11.4).

### `src/storefront/server/`: shared pure server logic

```ts
// pricing.ts
export function priceOrder(storefront: Storefront, lines: CartLine[]):
  | { lines: OrderLineResult[]; totalMinorUnits: number }
  | { error: 'unknown_product' | 'unavailable_product'; productId: string }

// transitions.ts
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['accepted', 'cancelled'], accepted: ['ready', 'cancelled'],
  ready: ['delivered', 'cancelled'], delivered: [], cancelled: [],
}
export function isAllowedTransition(from: OrderStatus, to: OrderStatus): boolean   // same -> same is handled by the caller

// adapter.ts
export interface OrderStoreAdapter {
  getStorefront(slug: string): Promise<StoredStorefront | undefined>
  putStorefront(item: StoredStorefront, opts: { mustNotExist: boolean }): Promise<boolean>
  transactCreateOrder(order: StoredOrder, idempotencyKey: string): Promise<{ created: true; order: StoredOrder } | { created: false }>
  getOrderByClientRequestId(slug: string, clientRequestId: string): Promise<StoredOrder | undefined>
  getOrder(slug: string, orderId: string): Promise<StoredOrder | undefined>
  listOrders(slug: string, since?: string): Promise<StoredOrder[]>
  conditionalUpdateStatus(slug: string, orderId: string, expected: OrderStatus, next: OrderStatus, now: string): Promise<{ ok: true; order: StoredOrder } | { ok: false }>
  incrementCounter(key: string, windowKey: string, ttl: number): Promise<number>
}
```

`createOrder`, `updateStatus`, `publish`, `verifyOwner` and the rate-limit checks are implemented once in `server/service.ts` against this interface.

### `src/storefront/customerPage/`: Customer page, cart, checkout, tracking

Non-visual logic (pure, unit and property testable):

```ts
// cart.ts
export interface CartLine { productId: string; quantity: number }
export function addToCart(cart: CartLine[], product: Product): CartLine[]          // unavailable product: unchanged (Requirement 4.4)
export function setQuantity(cart: CartLine[], productId: string, quantity: number): CartLine[]   // 0 removes the line (Requirement 4.6)
export function cartItemCount(cart: CartLine[]): number
export function cartDisplayTotal(cart: CartLine[], storefront: Storefront): number   // display only; server is authoritative

// checkoutForm.ts
export function validateCheckoutForm(form: CheckoutFormState, cart: CartLine[]): CheckoutErrors | null

// slug.ts
export function isValidSlugFormat(slug: string): boolean         // Requirement 10.9

// groupByCategory.ts
export function groupByCategory(products: Product[]): { category: string; products: Product[] }[]   // first-seen category order

// orderMemory.ts
export function rememberOrder(slug: string, orderId: string): void       // localStorage; Requirement 4.15
export function recallOrderIds(slug: string): string[]

// formatMoney.ts
export function formatMinorUnits(amount: number, currency: string): string   // Intl.NumberFormat, minor-unit aware
```

The page reads `?s=<slug>` and optional `&o=<orderId>`. A slug that fails `isValidSlugFormat` shows "shop not found" with no network request (Requirement 10.9). A valid `o` opens the Tracking_Page. A closed storefront shows the shop-closed message (Requirement 2.11). All dynamic text is rendered as React text children. `eval`, `new Function`, `innerHTML` and `dangerouslySetInnerHTML` are banned in `src/` by an oxlint rule plus a grep test (Requirements 4.18, 10.7).

#### Component tree (mobile first)

```mermaid
flowchart TD
    CP[CustomerPage: sets theme variables on root div] --> HDR[ShopHeader: name, tagline]
    CP --> LIST[ProductList]
    LIST --> CAT[CategorySection: h2 + grid]
    CAT --> PC[ProductCard: emoji, name, description, price, AddControl]
    PC --> QS[QuantityStepper: - qty +]
    CP --> SCB[StickyCartBar: count + total, fixed bottom]
    SCB -->|tap| SHEET[CartSheet: lines, steppers, total]
    SHEET --> CO[CheckoutForm: name, phone, address, note, Place Order]
    CO -->|201/200| TP[TrackingPage]
    TP --> ST[StatusTimeline: new, accepted, ready, delivered / cancelled]
    TP --> OL[OrderLines + total + status text]
    CP --> NF[ShopNotFound / ShopClosed]
```

| Component | Behavior | Requirements |
|---|---|---|
| `ShopHeader` | Shop name and tagline as plain text | 4.2 |
| `CategorySection` | Category heading followed by a CSS grid of `ProductCard`s | 4.2, 13.1 |
| `ProductCard` | Emoji (if any), name, description, formatted price, add control. Unavailable products show an "Unavailable" label and a disabled control | 4.3, 4.4, 13.1 |
| `QuantityStepper` | Add button that becomes `-`/count/`+`. Quantity 0 removes the line. Capped at 99 | 4.5, 4.6, 5.7 |
| `StickyCartBar` | Rendered only when the cart has at least one line. `position: fixed; bottom: 0`, shows item count and total. Opens `CartSheet` on tap. The page reserves bottom padding equal to the bar height so the last card is never covered | 13.2, 13.3 |
| `CartSheet` | Bottom sheet listing lines with steppers and the display total, containing `CheckoutForm` | 4.5, 13.3 |
| `CheckoutForm` | Name and phone required, address and note optional. Field-level messages beside each field. On submit generates `crypto.randomUUID()` for a new attempt, keeps the same id while the request is in flight or failed, and creates a new id only after success or after the cart changes. A network failure keeps cart and form and shows a retry message. No payment step | 4.7 to 4.9, 4.16, 4.17 |
| `TrackingPage` | Shows lines, server total and the `StatusTimeline`. Polls `fetchOrder` every 5 s while visible (paused when hidden or offline), applies new status without a reload | 4.12 to 4.14 |
| `StatusTimeline` | Ordered list of `new`, `accepted`, `ready`, `delivered`. The current step has `aria-current="step"` and a highlighted class, earlier steps are marked done. When status is `cancelled` it renders a single cancelled state instead of the progress | 13.6, 13.7 |

Layout rules: single column product grid using `grid-template-columns: repeat(auto-fill, minmax(var(--ps-card-min), 1fr))`, no fixed widths, `box-sizing: border-box`, `overflow-wrap: anywhere` on text. This holds at 320 px with no horizontal scroll (Requirement 13.4). Every interactive control uses `min-height: var(--ps-tap-min); min-width: var(--ps-tap-min)` (Requirement 13.5).

#### Theming with CSS custom properties

`src/storefront/theme/themes.ts` is the only place with literal style values.

```ts
export const THEME_VAR_NAMES = [
  '--ps-color-bg', '--ps-color-surface', '--ps-color-text', '--ps-color-text-muted',
  '--ps-color-primary', '--ps-color-on-primary', '--ps-color-border',
  '--ps-color-danger', '--ps-color-success', '--ps-color-disabled',
  '--ps-font-body', '--ps-font-heading',
  '--ps-font-size-sm', '--ps-font-size-md', '--ps-font-size-lg', '--ps-font-size-xl',
  '--ps-space-1', '--ps-space-2', '--ps-space-3', '--ps-space-4', '--ps-space-6',
  '--ps-radius-sm', '--ps-radius-md', '--ps-radius-lg', '--ps-radius-pill',
  '--ps-shadow-card', '--ps-shadow-bar',
  '--ps-tap-min', '--ps-card-min', '--ps-bar-height',
] as const
export type ThemeVarName = (typeof THEME_VAR_NAMES)[number]
export type ThemeVars = Record<ThemeVarName, string>

export const DEFAULT_THEME: ThemeVars = { /* e.g. '--ps-tap-min': '44px', '--ps-card-min': '160px', ... */ }
export const THEMES: Record<string, ThemeVars> = { default: DEFAULT_THEME, warm: { ...DEFAULT_THEME, /* overrides */ }, dark: { ...DEFAULT_THEME, /* overrides */ } }

/** Unknown ids fall back to DEFAULT_THEME (Requirement 13.10). Uses Object.hasOwn, so 'constructor' or '__proto__' resolve to default. */
export function resolveTheme(themeId: string): ThemeVars
/** Sets each variable on the given element with element.style.setProperty. */
export function applyTheme(el: HTMLElement, vars: ThemeVars): void
```

- `CustomerPage` renders a root `<div data-theme={resolvedId}>` and calls `applyTheme(rootEl, resolveTheme(storefront.themeId))` once the storefront loads (Requirement 13.9). Before the storefront loads, the default theme is applied so the loading and not-found screens are styled too.
- `themeId` comes from untrusted storefront data. It is only used as a key into the static `THEMES` map. It is never put into a CSS string, a class name or a URL, and theme values never come from the server, so a hostile storefront cannot inject CSS.
- Component styles live in `customerPage.css` and use only `var(--ps-...)` for every color, font, spacing, radius, shadow and size (Requirement 13.8). A unit test reads all customer CSS files and fails on color literals (`#`, `rgb(`, `hsl(`), font-family names, or length literals other than `0` outside `var(`. The one literal allowed is inside `@media` conditions, and the design uses none because the layout is fluid.
- Adding a theme means adding an entry to `THEMES`. Themes ship in the bundle, so no extra network request is needed and the CSP stays strict.

#### Content Security Policy

Applied to the production `index.html` by a Vite `transformIndexHtml` step as a `<meta http-equiv="Content-Security-Policy">` tag, and as a response header if the host supports it:

```
default-src 'none';
script-src 'self';
style-src 'self' 'unsafe-inline';
connect-src 'self' <VITE_STOREFRONT_API_URL origin> <VITE_AI_API_URL origin>;
img-src 'self' data: blob:;
font-src 'self';
manifest-src 'self';
base-uri 'self';
form-action 'self'
```

`connect-src` origins are taken from the configured API URLs at build time, and an unset URL adds nothing. `'unsafe-inline'` is allowed for styles only, because `style.setProperty` and React style props need it. Scripts never allow inline or eval. The QR code is drawn to a canvas or an SVG element, which needs `blob:` or `data:` only for images (Requirement 10.8). A build test parses the generated `index.html` and compares the policy to the expected directives. The `wa.me` links are navigations, not fetches, and are not governed by `connect-src`. If `worker-src` or `manifest-src` are needed for the PWA service worker, they are added as `'self'`.

---

## Data Models

### DynamoDB single-table design (`OrderStoreTable`)

On-demand table with partition key `pk` (string), sort key `sk` (string), TTL attribute `ttl` (epoch seconds). No GSI is needed: all access is by exact key or by `pk` plus `sk` prefix.

| Item | `pk` | `sk` | Notable attributes | TTL |
|---|---|---|---|---|
| Storefront | `SHOP#<slug>` | `META` | `storefront`, `tokenHash`, `closed`, `createdAt`, `updatedAt` | No |
| Order | `SHOP#<slug>` | `ORDER#<orderId>` | `order`, `status`, `clientRequestId`, `createdAt`, `updatedAt` | 90 days from creation (Requirement 9.4) |
| Idempotency_Item | `SHOP#<slug>` | `IDEMP#<clientRequestId>` | `orderId` (pointer only) | Same as the order |
| Publish IP counter | `RATE#PUBLISH#<ipHash>` | `WINDOW#<start>` | `count` | Short (2 windows) |
| Order IP counter | `RATE#ORDERIP#<ipHash>` | `WINDOW#<start>` | `count` | Short |
| Order shop counter | `RATE#SHOP#<slug>` | `WINDOW#<start>` | `count` | Short |
| AI daily cap counter | `AIQUOTA` | `DAY#<yyyy-mm-dd>` | `count` | 2 days |

The Order_Transaction writes the Order item and the Idempotency_Item together, each with `attribute_not_exists(pk)`. Owner polling uses `Query pk = SHOP#<slug> AND begins_with(sk, 'ORDER#')` with a filter on `updatedAt > :since`. Only published storefronts, orders, idempotency items and counters are written to the table (Requirement 9.15). Logs and counters never contain names, phones, addresses, notes, prompt text, tokens or hashes.

### `Storefront` / `Product`

Defined once in `src/schema/stack.ts` (see above). Prices are integer minor units.

### `Order`

Defined once in `contract.ts`. The server is the only writer of `unitPriceMinorUnits`, `lineTotalMinorUnits` and `totalMinorUnits`. Existing orders keep their recorded prices when the storefront is later updated, because the order stores its own priced lines (Requirement 5.13).

### Status transition table

| From \ To | new | accepted | ready | delivered | cancelled |
|---|---|---|---|---|---|
| **new** | repeat, OK | allowed | rejected | rejected | allowed |
| **accepted** | rejected | repeat, OK | allowed | rejected | allowed |
| **ready** | rejected | rejected | repeat, OK | allowed | allowed |
| **delivered** | rejected | rejected | rejected | repeat, OK | rejected |
| **cancelled** | rejected | rejected | rejected | rejected | repeat, OK |

### `Publication` (IndexedDB)

`{ stackId, slug, ownerToken, publishedAt }` in the new `publications` Dexie table. It is never part of the Stack, version history, share links or AI requests.

### Imported records

Imported rows reuse the existing `RecordRow` shape with `orderId` and `paid` fields in `data`. No new Dexie table is needed for them.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

All seven properties below are mandatory, and none is optional. Property 6 (import idempotence) and Property 7 (storefront round trip) are explicitly required. Each is implemented as exactly one fast-check test. Properties that call async code (Properties 2, 5 and 6, and Property 3's adapter check) use `fc.asyncProperty`.

### Property 1: Order totals equal the server-priced sum

*For any* published `Storefront` and *for any* array of cart lines that reference only available products of that storefront with quantities from 1 to 99, `priceOrder` produces a `totalMinorUnits` equal to the sum over lines of `product.priceMinorUnits * quantity`, regardless of any price or total a client attempts to supply in the request body.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

### Property 2: Order creation is idempotent under retries

*For any* valid order-creation request with a UUID `clientRequestId` and *for any* retry count N from 1 to 10, submitting the identical request N times, sequentially or concurrently, results in exactly one stored order and the same `orderId`, `totalMinorUnits` and customer details in every response.

**Validates: Requirements 5.9, 5.10, 5.11, 5.16, 5.17, 5.18**

### Property 3: Only allowed status transitions succeed

*For all* pairs `(from, to)` of `Order_Status` values, a status-update request is accepted if and only if `from === to` or `(from, to)` is in `ALLOWED_TRANSITIONS`, and a request for any other pair is rejected and leaves the stored status unchanged.

**Validates: Requirements 6.1, 6.2, 6.5**

### Property 4: Schema migration preserves existing data

*For all* valid `Stack` values of an older `schemaVersion`, migrating to the current version and validating with `StackSchema` yields a valid `Stack` whose `name`, `version`, `collections`, `cards`, `questions` and `settings` equal the originals and whose `storefront` is absent.

**Validates: Requirements 1.9, 1.10, 1.11**

### Property 5: Only the issued owner token authorizes owner endpoints

*For any* published storefront with issued Owner_Token T and *for any* string T' different from T (including empty and missing), every Owner_Endpoint called with T' is rejected with the same generic unauthorized response, while the same call with T succeeds. The token functions are awaited (`await verifyToken(...)`) in the test.

**Validates: Requirements 3.4, 3.5, 3.6, 3.7**

### Property 6: Importing an order is idempotent

*For any* valid `Order` and *for any* import count K from 1 to 10, calling `importOrders` K times with that order leaves the same `Local_Records` (ids, `orderId` and field values) as calling it once.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4**

### Property 7: Storefront schema round trip

*For any* valid `Storefront`, parsing the JSON serialization of it with `StorefrontSchema` yields a value deeply equal to the original.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7**

---

## Error Handling

| Scenario | Behavior |
|---|---|
| Owner endpoint with missing or wrong token | `401` with one generic body that does not reveal whether the shop exists (Requirement 3.6). The client throws `UnauthorizedError`. The poller stops and the app shows that the storefront needs to be published again (Requirement 6.17). |
| Publish with no available product | `confirmPublish` throws `NoAvailableProductsError`. No request is sent (Requirement 2.12). |
| `POST /storefronts` over 100 KB | `413 payload_too_large`, checked before JSON parsing (Requirement 9.18). |
| Order body over 16 KB | `413 payload_too_large` (Requirements 9.19, 10.4). |
| Publish rate limit exceeded (per IP) | `429 rate_limited` (Requirement 9.17). |
| Order rate limit exceeded (per IP or per shop) | `429 rate_limited`. The client shows a retry message (Requirement 9.10). |
| `clientRequestId` missing or not a UUID | `400 validation` with field name `clientRequestId` (Requirements 5.9, 5.14). |
| Unknown product id in an order | `400 validation` (Requirement 5.5). |
| Unavailable product in an order | `400` with `productId` in the body (Requirement 5.6). |
| Quantity not an integer from 1 to 99, or 0 or more than 50 lines | `400 validation` (Requirements 5.7, 5.8). |
| Repeated `clientRequestId` for the same slug | `200` with the existing order and its customer details, no new write (Requirements 5.10, 5.15). |
| `TransactionCanceledException` on order creation | Read the Idempotency_Item and the order it points to and return it. No second order (Requirement 5.18). |
| Disallowed status transition | `409` with `ConflictResponse` (current order), stored status unchanged (Requirement 6.2). |
| Status write condition fails (status changed meanwhile) | `ConditionalCheckFailedException` is mapped to `409` with `ConflictResponse` containing the current order. The inbox displays that status (Requirements 6.19, 6.20). |
| Status update with no valid token | `401` (Requirement 6.4). |
| Network unreachable on Place Order | The page keeps cart and form values, keeps the same `clientRequestId`, and shows a retry message (Requirement 4.16). |
| Zod validation failure on any request | `400` listing field names only, never submitted values (Requirement 10.5). |
| Malformed slug in the link | "Shop not found", no request made (Requirement 10.9). |
| Storefront unpublished | Customer page shows the shop-closed message (Requirement 2.11). |
| Poll request fails | The delay grows up to 5 minutes and shown orders stay (Requirement 6.16). |
| AI backend URL not configured, or AI route says not configured | Show "AI is not set up yet. You can still use your apps and edit them by hand." with no network request when the URL is unset. "AI request failed" is never shown for this case (Requirements 12.1, 12.2, 12.5). |
| AI daily cap reached | Show that the daily AI limit is reached and the app still works (Requirements 9.11, 12.3). |
| Any AI error | The last valid Stack version is kept (Requirement 12.4). |
| Unknown `themeId` | The Default_Theme is applied (Requirement 13.10). |
| Stack has no collection for orders | `ensureOrdersCollection` creates one in a new Stack version (Requirement 7.8). |

Server logs contain only counts and error codes (`{ route, statusCode, count? }`), never customer data, prompt text, Owner_Tokens or Token_Hashes (Requirements 3.11, 9.12, 9.13, 9.14).

---

## Testing Strategy

The feature mixes pure logic (pricing, transitions, token handling, migration, cart, poller delay, import), infrastructure (SAM, DynamoDB, API Gateway) and UI rendering. Property-based tests target the pure logic. Infrastructure and rendering use example, integration and snapshot tests.

### Property-based tests (mandatory)

- Library: **fast-check** with Vitest. Each property runs at least 100 iterations (`numRuns: 100` or more).
- Each property is one test, tagged with a comment `// Feature: live-storefront, Property N: <text>`.
- All seven properties are required. None is marked optional in the task phase. Properties 6 and 7 are called out as required.
- Token and storage code is async, so Properties 2, 5 and 6 use `fc.asyncProperty` and `await` every call.

| Property | Generators | Checks |
|---|---|---|
| 1 Totals | Random storefronts (up to 50 products, mixed availability), lines over available products, extra client price fields | `priceOrder` total equals the independent sum, client prices are ignored |
| 2 Idempotence | Orders with `fc.uuid()` ids, N in 1..10, sequential and `Promise.all` | One stored order, identical responses (including customer details), via `MemoryAdapter` whose `transactCreateOrder` enforces `attribute_not_exists` |
| 3 Transitions | All pairs of the five statuses (via `fc.constantFrom`) | `isAllowedTransition` matches the table, rejection leaves stored status unchanged |
| 4 Migration | Arbitrary valid older-version stacks | Pre-existing fields equal, valid under the current schema, no `storefront` |
| 5 Owner token | Random issued token and different strings (empty, unicode, near-misses) | `await verifyToken` is false for others and true for the issued token. Every owner handler returns the same 401 body |
| 6 Import idempotence | Random valid orders, K in 1..10 | `Local_Records` after K imports equal those after one |
| 7 Round trip | Arbitrary valid storefronts (emoji up to 16 chars, up to 50 products, unique ids) | `StorefrontSchema.parse(JSON.parse(JSON.stringify(sf)))` deep-equals `sf` |

### Unit tests (Vitest)

- Token_Module: `generateOwnerToken` returns at least 43 base64url characters and differs between calls. `hashToken` matches a known SHA-256 vector. `constantTimeEqualHex` returns false for one-character differences and for different lengths.
- Source scan: no file under `src/` contains `node:crypto` or an import from `'crypto'` (Requirement 3.13). Also no `eval`, `new Function`, `innerHTML` or `dangerouslySetInnerHTML` (Requirement 10.7).
- Schema: 51 products rejected, negative or non-integer price rejected, duplicate product ids rejected, emoji of 16 characters accepted and 17 rejected, unknown keys stripped, strings over 500 characters rejected.
- `ClientRequestIdSchema`: accepts a UUID, rejects `'abc'`, an empty string and a numeric counter string.
- Body limits: a 100 KB + 1 publish body and a 16 KB + 1 order body return `413` in both the Lambda handler and the Local_Dev_API.
- Rate limits: the publish limiter rejects the request after the configured count from one IP and allows a different IP.
- Order creation race: with a `MemoryAdapter`, two concurrent first requests with the same `clientRequestId` produce one order, and the loser returns the winner's order (the `TransactionCanceledException` path in the DDB adapter is exercised with a mocked DynamoDB client that throws it).
- Retry returns the original order even when the second request has a different cart.
- Status update: the stored status is checked by a conditional write. A `MemoryAdapter` that changes the status between read and write makes the handler return `409` with the current order, and the inbox shows that status.
- `buildPublishSummary`, `hasNoAvailableProducts`, `cartDisplayTotal`, `setQuantity(..., 0)`, `groupByCategory`, `validateCheckoutForm`, `isValidSlugFormat` (accepts a good slug, rejects `../etc`, empty and overlong), `nextPollDelayMs`, `ensureOrdersCollection`, `computeDashboardFigures`, `buildReminderLink` (with and without phone).
- Share and fork: for a stack with a publication, the share link payload contains neither the slug nor the Owner_Token, and a Forked_Stack has no `publications` row (Requirements 3.14, 3.15). A backup made without confirmation contains no token, and one made with confirmation validates and restores the token (Requirements 3.8 to 3.10).
- Theme: `resolveTheme('nope')`, `resolveTheme('')`, `resolveTheme('__proto__')` and `resolveTheme('constructor')` return `DEFAULT_THEME`. Every theme defines every name in `THEME_VAR_NAMES`.
- CSS scan: customer CSS files contain no color literal, font family name or non-zero length literal outside `var(...)` (Requirement 13.8).
- CSP: the built `index.html` contains the exact directives listed in the CSP section, and `connect-src` contains only `'self'` and the configured API origins.
- Production bundle: `dist/` contains no `LOCAL_DEV_BANNER_TEXT` (Requirement 11.6).

### Integration tests

- Lambda handler against the in-memory adapter and, where practical, a DynamoDB Local container: publish, fetch, update (same slug), unpublish (closed message), order lifecycle new to accepted to ready to delivered.
- Local_Dev_API two-tab scenario with two `localStorage`/`BroadcastChannel` stand-ins: state survives re-creating the API object (simulated reload), a `BroadcastChannel` message alone never changes state, and a status change in one tab is visible to the other after its next read (Requirements 11.3, 11.4, 11.7).
- SAM template checks with `sam validate` and assertions on the parsed template: Node 22 runtime, on-demand billing, TTL attribute, CORS origin from `AppOrigin`, stage throttling, IAM actions limited to the listed DynamoDB actions, no Bedrock mention, no hard-coded model id, `GeminiApiKey` is `NoEcho`. Handler tests mock `fetch` and check the JSON-mode request, the key in a header, the 429 mapping and that logs hold no key or prompt. This is infrastructure, so no property tests are used here.

### Snapshot and example tests (UI)

- Customer page snapshots at 320 px and 390 px widths: category headings, product cards, unavailable card, sticky cart bar visible only with items, cart sheet with checkout form, tracking page with the timeline at each status, and the cancelled state. Layout correctness (no horizontal scroll, 44 px tap targets) is asserted in a browser test (Playwright) by checking `document.documentElement.scrollWidth <= innerWidth` and bounding boxes of interactive elements.
- UI rendering is not covered by property tests, in line with the project's testing rule for presentation code.
