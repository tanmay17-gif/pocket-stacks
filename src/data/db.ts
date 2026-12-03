import Dexie from 'dexie'
import { z } from 'zod'
import type { Order } from '../storefront/api/contract'
import {
  ComponentSchema,
  FieldSchema,
  ProductSchema,
  QuestionSchema,
  StackSchema,
  StorefrontSchema,
  type Component,
  type Field,
  type Product,
  type Question,
  type Stack,
  type Storefront,
} from '../schema/stack'

// ── Patch (DS-DB) ────────────────────────────────────────────────────────────
// Each arm carries the forward data plus whatever its inverse needs, so an
// inversePatch can be derived without a database read (REQ-5.1).

export type Patch =
  | { type: 'addField'; collectionName: string; field: Field }
  | { type: 'removeField'; collectionName: string; fieldName: string }
  | { type: 'renameCard'; cardId: string; newTitle: string; oldTitle: string }
  | { type: 'addComponent'; cardId: string; component: Component }
  // Inverse of addComponent: removes the component at `componentIndex` (kept for the redo-free undo).
  | { type: 'removeComponent'; cardId: string; componentIndex: number; component: Component }
  | {
      type: 'updateComponent'
      cardId: string
      componentIndex: number
      component: Component
      previous: Component
    }
  | {
      type: 'setFormula'
      collectionName: string
      fieldName: string
      expr: string
      previousExpr: string
    }
  | { type: 'addQuestion'; question: Question }
  | { type: 'removeQuestion'; questionId: string; question: Question }
  | {
      type: 'setStorefront'
      storefront?: Storefront | undefined
      previous?: Storefront | undefined
    }
  | {
      type: 'updateProduct'
      productId: string
      product: Product
      previous: Product
    }
  // Rewind (REQ-15.7): replaces the whole Stack. Its inverse swaps `stack` and `previous`.
  | { type: 'restoreStack'; stack: Stack; previous: Stack }

// ── Row interfaces (DS-DB) ───────────────────────────────────────────────────

export interface StackRow {
  id: string
  name: string
  stack: Stack
  createdAt: string // ISO 8601
}

export interface StackVersionRow {
  id: string
  stackId: string
  patch: Patch
  inversePatch: Patch
  createdAt: string
}

export interface RecordRow {
  id: string
  stackId: string
  collectionName: string
  data: Record<string, unknown>
  createdAt: string
}

export interface BillRow {
  id: string
  stackId: string
  data: Record<string, unknown>
  createdAt: string
}

export interface ImportRow {
  id: string
  stackId: string
  orderCode: string
  data: Record<string, unknown>
  createdAt: string
}

export interface ImageRow {
  id: string // Image_Id: 16 random bytes, base64url (22 chars)
  stackId: string
  blob: Blob
  mimeType: string
  width: number
  height: number
  byteSize: number
  createdAt: string // ISO 8601
}

export interface AlertLedgerRow {
  orderId: string // primary key
  shopId: string // Published_Shop's stackId
  raisedAt: string // ISO 8601
}

/** Latest orders of one Published_Shop, written by the polling tab and read by the others (11.12). */
export interface OrderCacheRow {
  stackId: string // primary key
  orders: Order[]
  updatedAt: string // ISO 8601
  /** The Owner_Token was rejected: tabs show the re-publish message (Requirement 11.8). */
  authRejected?: boolean
}

export interface SettingRow {
  key: string
  value: string
}

export interface PublicationRow {
  stackId: string
  slug: string
  ownerToken: string
  publishedAt: string
  uploadedImageIds?: string[]
}

// ── Database ─────────────────────────────────────────────────────────────────

export class PocketStacksDB extends Dexie {
  stacks!: Dexie.Table<StackRow, string>
  stackVersions!: Dexie.Table<StackVersionRow, string>
  records!: Dexie.Table<RecordRow, string>
  bills!: Dexie.Table<BillRow, string>
  imports!: Dexie.Table<ImportRow, string>
  settings!: Dexie.Table<SettingRow, string>
  publications!: Dexie.Table<PublicationRow, string>
  images!: Dexie.Table<ImageRow, string>
  alertLedger!: Dexie.Table<AlertLedgerRow, string>
  orderCache!: Dexie.Table<OrderCacheRow, string>

  constructor(name = 'PocketStacksDB') {
    super(name)
    // REQ-1.10: any future schema change MUST bump the Dexie version number
    // (add this.version(2)...) and supply an .upgrade() migration callback so
    // the migration runs before any read or write. Never edit version(1).
    this.version(1).stores({
      stacks: '&id, name',
      stackVersions: '++id, stackId',
      records: '++id, stackId, collectionName, [stackId+collectionName]',
      bills: '++id, stackId',
      imports: '++id, stackId',
      settings: '&key',
    })
    // Adds the publications table (slug + Owner_Token, kept out of the Stack).
    this.version(2).stores({
      publications: '&stackId',
    })
    // Adds the images table (Photo_Blobs, kept out of the Stack JSON). Additive:
    // existing tables are untouched, so no upgrade callback is needed.
    this.version(3).stores({
      images: '&id, stackId',
    })
    // Adds the alertLedger table (one row per order already alerted). Additive, no upgrade needed.
    this.version(4).stores({
      alertLedger: '&orderId, shopId, raisedAt',
    })
    // Adds the orderCache table (shared poll results for other tabs). Additive, not part of backups.
    this.version(5).stores({
      orderCache: '&stackId',
    })
  }
}

export const db = new PocketStacksDB()

// ── Zod row schemas (backup/restore validation, REQ-6.4) ─────────────────────

export const PatchSchema: z.ZodType<Patch> = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('addField'),
    collectionName: z.string(),
    field: FieldSchema,
  }),
  z.object({
    type: z.literal('removeField'),
    collectionName: z.string(),
    fieldName: z.string(),
  }),
  z.object({
    type: z.literal('renameCard'),
    cardId: z.string(),
    newTitle: z.string(),
    oldTitle: z.string(),
  }),
  z.object({
    type: z.literal('addComponent'),
    cardId: z.string(),
    component: ComponentSchema,
  }),
  z.object({
    type: z.literal('removeComponent'),
    cardId: z.string(),
    componentIndex: z.number().int().min(0),
    component: ComponentSchema,
  }),
  z.object({
    type: z.literal('updateComponent'),
    cardId: z.string(),
    componentIndex: z.number().int().min(0),
    component: ComponentSchema,
    previous: ComponentSchema,
  }),
  z.object({
    type: z.literal('setFormula'),
    collectionName: z.string(),
    fieldName: z.string(),
    expr: z.string(),
    previousExpr: z.string(),
  }),
  z.object({ type: z.literal('addQuestion'), question: QuestionSchema }),
  z.object({
    type: z.literal('removeQuestion'),
    questionId: z.string(),
    question: QuestionSchema,
  }),
  z.object({
    type: z.literal('setStorefront'),
    storefront: StorefrontSchema.optional(),
    previous: StorefrontSchema.optional(),
  }),
  z.object({
    type: z.literal('updateProduct'),
    productId: z.string(),
    product: ProductSchema,
    previous: ProductSchema,
  }),
  z.object({
    type: z.literal('restoreStack'),
    stack: StackSchema,
    previous: StackSchema,
  }),
])

const DataSchema = z.record(z.string(), z.unknown())

export const StackRowSchema: z.ZodType<StackRow> = z.object({
  id: z.string(),
  name: z.string(),
  stack: StackSchema,
  createdAt: z.string(),
})

export const StackVersionRowSchema: z.ZodType<StackVersionRow> = z.object({
  id: z.string(),
  stackId: z.string(),
  patch: PatchSchema,
  inversePatch: PatchSchema,
  createdAt: z.string(),
})

export const RecordRowSchema: z.ZodType<RecordRow> = z.object({
  id: z.string(),
  stackId: z.string(),
  collectionName: z.string(),
  data: DataSchema,
  createdAt: z.string(),
})

export const BillRowSchema: z.ZodType<BillRow> = z.object({
  id: z.string(),
  stackId: z.string(),
  data: DataSchema,
  createdAt: z.string(),
})

export const ImportRowSchema: z.ZodType<ImportRow> = z.object({
  id: z.string(),
  stackId: z.string(),
  orderCode: z.string(),
  data: DataSchema,
  createdAt: z.string(),
})

export const SettingRowSchema: z.ZodType<SettingRow> = z.object({
  key: z.string(),
  value: z.string(),
})
