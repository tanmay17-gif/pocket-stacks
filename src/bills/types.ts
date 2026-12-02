import { z } from 'zod'

/** All monetary values are integers in minor units (paise, cents, ...). */
export interface LineItem {
  description: string
  quantity: number // positive integer
  unitPrice: number // integer minor units
  lineTotal: number // quantity * unitPrice, integer minor units
}

export const LineItemSchema = z.object({
  description: z.string().min(1).max(500),
  quantity: z.number().int().positive(),
  unitPrice: z.number().int().min(0),
  lineTotal: z.number().int().min(0),
})

export interface BillData {
  billNumber: string
  billDate: string // ISO 8601 date string
  shopName?: string
  customerName: string
  recordId: string
  lineItems: LineItem[]
  discount: number
  tax: number
  grossTotal: number
  netTotal: number
  paid: number
  balanceDue: number
  billNote?: string
  currency: string // ISO 4217
}

export const BillDataSchema: z.ZodType<BillData> = z.object({
  billNumber: z.string().min(1).max(20),
  billDate: z.string().min(1),
  shopName: z.string().max(200).optional(),
  customerName: z.string().min(1).max(200),
  recordId: z.string().min(1),
  lineItems: z.array(LineItemSchema).min(1),
  discount: z.number().int().min(0),
  tax: z.number().int().min(0),
  grossTotal: z.number().int().min(0),
  netTotal: z.number().int().min(0),
  paid: z.number().int().min(0),
  balanceDue: z.number().int(), // negative when overpaid
  billNote: z.string().max(500).optional(),
  currency: z.string().length(3),
})
