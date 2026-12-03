/**
 * Shared Zod contract for the Storefront API.
 * Used by the browser client, the Lambda and the Local_Dev_API.
 *
 * All objects use Zod's default behavior, which strips unknown keys (Requirement 10.6).
 */
import { z } from 'zod'
import { StorefrontSchema } from '../../schema/stack'

export const SlugSchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]{6}$/)
/** >= 16 random bytes as base64url (22+ characters). */
export const OrderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/)
/** Image_Id: random base64url, same shape as `Product.imageId`. */
export const ImageIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/)
/** Responses of the image write endpoints. */
export const ImageWriteResponseSchema = z.object({ imageId: ImageIdSchema })
/** Random v4 UUID (Requirements 5.9, 5.14). */
export const ClientRequestIdSchema = z.uuid()

// ── Owner endpoints ──────────────────────────────────────────────────────────

export const PublishRequestSchema = z.object({ storefront: StorefrontSchema })
export const PublishResponseSchema = z.object({
  slug: SlugSchema,
  ownerToken: z.string().min(43), // 32 bytes as base64url = 43 chars
  publicUrl: z.string().min(1),
})
export const UpdateRequestSchema = z.object({ storefront: StorefrontSchema })
export const UpdateResponseSchema = z.object({ slug: SlugSchema })

// ── Public read ──────────────────────────────────────────────────────────────

export const PublicStorefrontResponseSchema = z.object({
  slug: SlugSchema,
  storefront: StorefrontSchema,
  closed: z.boolean(), // true after unpublish (Requirement 2.11)
})

// ── Orders ───────────────────────────────────────────────────────────────────

export const CartLineSchema = z.object({
  productId: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(99), // Requirement 5.7
})

export const OrderCreateRequestSchema = z.object({
  clientRequestId: ClientRequestIdSchema,
  customerName: z.string().min(1).max(200),
  phone: z.string().min(5).max(20),
  address: z.string().max(500).optional(),
  note: z.string().max(500).optional(),
  lines: z.array(CartLineSchema).min(1).max(50), // Requirement 5.8
})

export const ORDER_STATUSES = ['new', 'accepted', 'ready', 'delivered', 'cancelled'] as const
export const OrderStatusSchema = z.enum(ORDER_STATUSES)

export const OrderLineResultSchema = z.object({
  productId: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unitPriceMinorUnits: z.number().int(),
  lineTotalMinorUnits: z.number().int(),
})

export const OrderSchema = z.object({
  orderId: OrderIdSchema,
  slug: SlugSchema,
  status: OrderStatusSchema,
  customerName: z.string(),
  phone: z.string(),
  address: z.string().optional(),
  note: z.string().optional(),
  lines: z.array(OrderLineResultSchema).min(1),
  totalMinorUnits: z.number().int().min(0),
  currency: z.string().length(3),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const StatusUpdateRequestSchema = z.object({ status: OrderStatusSchema })

/** Returned with HTTP 409 when the conditional status write fails (Requirement 6.19). */
export const ConflictResponseSchema = z.object({
  error: z.literal('conflict'),
  order: OrderSchema,
})

export const OrdersPollResponseSchema = z.object({
  orders: z.array(OrderSchema),
  serverTime: z.string(),
})

/** Query parameters of the owner poll route. */
export const PollQuerySchema = z.object({ since: z.string().max(64).optional() })

/** Error body: stable code plus field names only, never submitted values (Requirement 10.5). */
export const ErrorResponseSchema = z.object({
  error: z.string(),
  fields: z.array(z.string()).optional(),
  productId: z.string().optional(), // unavailable product (Requirement 5.6)
})

// ── Body-size limits in bytes (Requirements 9.18, 9.19, 10.4) ────────────────

export const BODY_LIMITS = {
  publish: 100 * 1024, // POST /storefronts and PUT /storefronts/:slug
  orderCreate: 16 * 1024, // POST /storefronts/:slug/orders
  statusUpdate: 1024, // PATCH order status
  other: 1024, // DELETE and any other route with a body
} as const

// ── Types ────────────────────────────────────────────────────────────────────

export type PublishRequest = z.infer<typeof PublishRequestSchema>
export type PublishResponse = z.infer<typeof PublishResponseSchema>
export type UpdateRequest = z.infer<typeof UpdateRequestSchema>
export type UpdateResponse = z.infer<typeof UpdateResponseSchema>
export type PublicStorefrontResponse = z.infer<typeof PublicStorefrontResponseSchema>
export type CartLine = z.infer<typeof CartLineSchema>
export type OrderCreateRequest = z.infer<typeof OrderCreateRequestSchema>
export type OrderStatus = z.infer<typeof OrderStatusSchema>
export type OrderLineResult = z.infer<typeof OrderLineResultSchema>
export type Order = z.infer<typeof OrderSchema>
export type StatusUpdateRequest = z.infer<typeof StatusUpdateRequestSchema>
export type ConflictResponse = z.infer<typeof ConflictResponseSchema>
export type OrdersPollResponse = z.infer<typeof OrdersPollResponseSchema>
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>

// ── Safe validation errors ───────────────────────────────────────────────────

/**
 * Builds a validation error body from a ZodError using dotted field paths only.
 * Issue messages and received values are deliberately dropped (Requirement 10.5).
 */
export function validationErrorResponse(error: z.ZodError): ErrorResponse {
  const fields = [
    ...new Set(error.issues.map((i) => i.path.map(String).join('.') || '(body)')),
  ]
  return { error: 'validation', fields }
}
