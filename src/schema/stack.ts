import { z } from 'zod'
import { FormulaError, parseFormula } from '../engine/formula'
import { migrate } from './migrations'

/** Any string in a stack is at most 500 chars (REQ-SCH-018). */
const S = z.string().max(500)

// ── Fields (DS-SCH-003) ──────────────────────────────────────────────────────

const fieldBase = {
  name: z.string().min(1).max(100),
  label: z.string().max(200).optional(),
  required: z.boolean().optional(),
}

export const FieldSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), ...fieldBase }),
  z.object({ type: z.literal('number'), ...fieldBase }),
  z.object({ type: z.literal('money'), ...fieldBase }),
  z.object({ type: z.literal('date'), ...fieldBase }),
  z.object({
    type: z.literal('dropdown'),
    ...fieldBase,
    options: z.array(S).max(50),
  }),
  z.object({ type: z.literal('checkbox'), ...fieldBase }),
  z.object({ type: z.literal('photo'), ...fieldBase }),
  z
    .object({ type: z.literal('formula'), ...fieldBase, expr: S })
    .superRefine((field, ctx) => {
      try {
        parseFormula(field.expr)
      } catch (e) {
        if (e instanceof FormulaError) {
          ctx.addIssue({
            code: 'custom',
            message: `Invalid formula: ${e.message}`,
            path: ['expr'],
          })
        } else {
          throw e
        }
      }
    }),
])

// ── Collections (DS-SCH-002) ─────────────────────────────────────────────────

export const CollectionsSchema = z
  .record(
    z.string().min(1).max(100),
    z.object({ fields: z.array(FieldSchema).max(40) }),
  )
  .refine((obj) => Object.keys(obj).length <= 10, {
    message: 'At most 10 collections',
  })

// ── Button actions (DS-SCH-005) ──────────────────────────────────────────────

export const ButtonActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('goto'), card: S }),
  z.object({ type: z.literal('save'), collection: S }),
  z.object({ type: z.literal('update'), collection: S, id: S }),
  z.object({ type: z.literal('delete'), collection: S, id: S }),
  z.object({ type: z.literal('set'), field: S, value: S }),
  z.object({ type: z.literal('calculate'), formula: S, into: S }),
  z.object({ type: z.literal('message'), template: S }),
  z.object({ type: z.literal('makePdf'), template: S }),
  z.object({ type: z.literal('share'), what: z.enum(['stack', 'card']) }),
  z.object({ type: z.literal('sendOrder'), collection: S }),
  z.object({ type: z.literal('scanQr'), into: S }),
  z.object({ type: z.literal('exportBackup') }),
])

// ── Components (DS-SCH-004) ──────────────────────────────────────────────────

export type Component =
  | { type: 'text'; content: string }
  | { type: 'textInput'; field: string; placeholder?: string }
  | { type: 'numberInput'; field: string; placeholder?: string }
  | { type: 'datePicker'; field: string }
  | { type: 'dropdown'; field: string }
  | { type: 'checkbox'; field: string; label?: string }
  | { type: 'button'; label: string; actions: ButtonAction[] }
  | { type: 'list'; from: string; card: string; limit?: number }
  | { type: 'table'; from: string; columns: string[] }
  | { type: 'container'; components: Component[] }
  | { type: 'image'; src: string; alt?: string }
  | { type: 'photo'; field: string }
  | { type: 'chart'; from: string; x: string; y: string; kind: 'bar' | 'line' }
  | { type: 'timer'; label?: string; durationField?: string }
  | { type: 'qr'; value: string }
  | { type: 'form'; collection: string; fields: string[] }

export const ComponentSchema: z.ZodType<Component> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), content: S }),
    z.object({
      type: z.literal('textInput'),
      field: S,
      placeholder: S.optional(),
    }),
    z.object({
      type: z.literal('numberInput'),
      field: S,
      placeholder: S.optional(),
    }),
    z.object({ type: z.literal('datePicker'), field: S }),
    z.object({ type: z.literal('dropdown'), field: S }),
    z.object({ type: z.literal('checkbox'), field: S, label: S.optional() }),
    z.object({
      type: z.literal('button'),
      label: z.string().max(100),
      actions: z.array(ButtonActionSchema).max(10),
    }),
    z.object({
      type: z.literal('list'),
      from: S,
      card: S,
      limit: z.number().max(500).optional(),
    }),
    z.object({
      type: z.literal('table'),
      from: S,
      columns: z.array(S).max(20),
    }),
    z.object({
      type: z.literal('container'),
      components: z.array(ComponentSchema).max(20),
    }),
    z.object({
      type: z.literal('image'),
      src: S,
      alt: S.optional(),
    }),
    z.object({ type: z.literal('photo'), field: S }),
    z.object({
      type: z.literal('chart'),
      from: S,
      x: S,
      y: S,
      kind: z.enum(['bar', 'line']),
    }),
    z.object({
      type: z.literal('timer'),
      label: S.optional(),
      durationField: S.optional(),
    }),
    z.object({ type: z.literal('qr'), value: S }),
    z.object({
      type: z.literal('form'),
      collection: S,
      fields: z.array(S).max(40),
    }),
  ]),
)

// ── Card, Question, Settings ─────────────────────────────────────────────────

export const CardSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  components: z.array(ComponentSchema).max(40),
})

export const QuestionSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().min(1).max(200),
  from: z.string().min(1).max(100),
  where: S.optional(),
  sort: z
    .object({
      field: S,
      dir: z.enum(['asc', 'desc']),
    })
    .optional(),
  total: S.optional(),
})

export const SettingsSchema = z.object({
  shopName: z.string().max(200).optional(),
  currency: z.string().length(3).optional(),
  whatsapp: z.string().max(20).optional(),
  billNote: z.string().max(500).optional(),
})

// ── Storefront and Product (live-storefront) ─────────────────────────────────

export const ProductSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(500),
  description: z.string().max(500),
  priceMinorUnits: z.number().int().min(0),
  category: z.string().min(1).max(500),
  emoji: z.string().max(16).optional(),
  imageId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{22,64}$/)
    .optional(),
  available: z.boolean(),
})

export const StorefrontSchema = z
  .object({
    shopName: z.string().min(1).max(500),
    tagline: z.string().max(500).optional(),
    themeId: z.string().min(1).max(100),
    currency: z.string().length(3),
    whatsapp: z.string().max(20),
    products: z.array(ProductSchema).max(50),
    /** Whether visitors may copy this shop with "Make it mine". Absent means false. */
    copyPermission: z.boolean().optional(),
    /** Optional cover photo reference (same Image_Id pattern as a product's imageId). */
    coverImageId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{22,64}$/)
      .optional(),
  })
  .refine(
    (sf) => new Set(sf.products.map((p) => p.id)).size === sf.products.length,
    { message: 'Duplicate product id', path: ['products'] },
  )

// ── forkedFrom chain (landing-alerts-remix, Requirement 14.3) ────────────────

export interface ForkedFrom {
  name: string
  version: number
  from?: ForkedFrom
}

/** Maximum number of levels in a forkedFrom chain. */
export const MAX_FORKED_FROM_DEPTH = 10

/** Builds a schema allowing `levels` nested { name, version, from? } objects. Old shape stays valid. */
function forkedFromLevels(levels: number): z.ZodType<ForkedFrom> {
  const base = { name: S, version: z.number().int().min(1) }
  // The last allowed level must not carry `from`; otherwise zod would silently strip a deeper chain.
  if (levels <= 1) return z.object({ ...base, from: z.never().optional() }) as z.ZodType<ForkedFrom>
  return z.object({ ...base, from: forkedFromLevels(levels - 1).optional() })
}

export const ForkedFromSchema: z.ZodType<ForkedFrom> = forkedFromLevels(MAX_FORKED_FROM_DEPTH)

// ── Stack (DS-SCH-001) ───────────────────────────────────────────────────────

export const StackSchema = z
  .object({
    schemaVersion: z.number().int().min(1),
    name: z.string().min(1).max(500),
    version: z.number().int().min(1),
    forkedFrom: ForkedFromSchema.optional(),
    collections: CollectionsSchema,
    cards: z.array(CardSchema).min(1).max(30),
    questions: z.array(QuestionSchema).max(20),
    settings: SettingsSchema.optional(),
    storefront: StorefrontSchema.optional(),
  })
  .refine((s) => JSON.stringify(s).length <= 204_800, {
    message: 'Stack exceeds 200 KB',
  })

export type Stack = z.infer<typeof StackSchema>
export type Card = z.infer<typeof CardSchema>
export type Field = z.infer<typeof FieldSchema>
export type ButtonAction = z.infer<typeof ButtonActionSchema>
export type Question = z.infer<typeof QuestionSchema>
export type Settings = z.infer<typeof SettingsSchema>
export type Product = z.infer<typeof ProductSchema>
export type Storefront = z.infer<typeof StorefrontSchema>

// ── loadStack (DS-SCH-008) ───────────────────────────────────────────────────

/**
 * Validates `raw` and returns a typed Stack. Runs migrations first.
 * Throws ZodError on any failure.
 */
export function loadStack(raw: unknown): Stack {
  const version =
    typeof raw === 'object' && raw !== null
      ? (raw as { schemaVersion?: unknown }).schemaVersion
      : undefined
  if (typeof version !== 'number') {
    // Let the schema produce a proper ZodError for the missing/invalid field.
    return StackSchema.parse(raw)
  }
  return StackSchema.parse(migrate(raw, version))
}
