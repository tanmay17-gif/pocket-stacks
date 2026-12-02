import { z } from 'zod'
import type { ButtonAction, Settings, Stack } from '../schema/stack'
import type { PocketStacksDB } from '../data/db'
import {
  handleDelete,
  handleSave,
  handleSet,
  handleUpdate,
} from '../data/actionHandlers'
import {
  computeBalanceDue,
  computeGrossTotal,
  computeLineTotal,
  computeNetTotal,
} from '../bills/arithmetic'
import { getNextBillNumber, incrementBillCounter } from '../bills/billNumber'
import { storeBill } from '../bills/billStore'
import { generateBill } from '../bills/pdfGenerator'
import { shareBill } from '../bills/share'
import type { BillData, LineItem } from '../bills/types'
import type { Navigation } from './useNavigation'

export type ActionContext = {
  stack: Stack
  navigation: Navigation
  record: Record<string, unknown>
  setRecord: (r: Record<string, unknown>) => void
  /** Data layer handles; required for save/update/delete. */
  db?: PocketStacksDB
  stackId?: string
  /** Surfaces a plain-English error to the user. Defaults to console.error. */
  toast?: (message: string) => void
  /** Surfaces makePdf errors. Falls back to toast when absent. */
  onError?: (message: string) => void
}

const RecordInputSchema = z.object({
  id: z.string().optional(),
  customerName: z.string().optional(),
  lineItems: z
    .array(
      z.object({
        description: z.string().optional(),
        quantity: z.coerce.number().optional(),
        unitPrice: z.coerce.number().optional(),
      }),
    )
    .optional(),
  discount: z.coerce.number().optional(),
  tax: z.coerce.number().optional(),
  paid: z.coerce.number().optional(),
})

/**
 * Builds BillData from the current record and stack settings (DS-ACT).
 * All totals come from arithmetic.ts (REQ-9.1); inputs are validated (REQ-10.2).
 */
function assembleBillData(
  record: Record<string, unknown>,
  settings: Settings | undefined,
  billNumber: string,
): BillData {
  const input = RecordInputSchema.parse(record)
  const lineItems: LineItem[] = (input.lineItems ?? []).map((li) => {
    const quantity = li.quantity ?? 0
    const unitPrice = li.unitPrice ?? 0
    return {
      description: li.description ?? '',
      quantity,
      unitPrice,
      lineTotal: computeLineTotal(quantity, unitPrice),
    }
  })
  const discount = input.discount ?? 0
  const tax = input.tax ?? 0
  const paid = input.paid ?? 0
  const grossTotal = computeGrossTotal(lineItems)
  const netTotal = computeNetTotal(grossTotal, discount, tax)
  const balanceDue = computeBalanceDue(netTotal, paid)
  return {
    billNumber,
    billDate: new Date().toISOString().slice(0, 10),
    shopName: settings?.shopName,
    customerName: input.customerName ?? '',
    recordId: input.id ?? '',
    lineItems,
    discount,
    tax,
    grossTotal,
    netTotal,
    paid,
    balanceDue,
    billNote: settings?.billNote,
    currency: settings?.currency ?? 'INR',
  }
}

/**
 * Runs actions in order. Never throws (REQ-RND-014). A failing action is
 * reported via ctx.toast and the remaining actions still run (REQ-2.1–2.4).
 */
export async function runActions(
  actions: ButtonAction[],
  ctx: ActionContext,
): Promise<void> {
  const toast = ctx.toast ?? ((m: string) => console.error(m))
  let record = ctx.record
  for (const action of actions) {
    try {
      switch (action.type) {
        case 'goto':
          ctx.navigation.goto(action.card)
          break
        case 'save':
        case 'update':
        case 'delete': {
          if (!ctx.db || !ctx.stackId) {
            throw new Error('Could not reach your saved data.')
          }
          if (action.type === 'save') {
            await handleSave(action, record, ctx.stackId, ctx.db)
          } else if (action.type === 'update') {
            await handleUpdate(action, record, ctx.stackId, ctx.db)
          } else {
            await handleDelete(action, ctx.stackId, ctx.db)
          }
          break
        }
        case 'set':
          record = handleSet(action, record)
          ctx.setRecord(record)
          break
        case 'makePdf': {
          if (action.template !== 'default') {
            console.warn('Unknown bill template:', action.template)
            break
          }
          const onError = ctx.onError ?? toast
          try {
            if (!ctx.db || !ctx.stackId) {
              throw new Error('Could not reach your saved data.')
            }
            const { billNumber, counter } = await getNextBillNumber(ctx.db)
            const billData = assembleBillData(
              record,
              ctx.stack.settings,
              billNumber,
            )
            const blob = await generateBill(billData)
            await storeBill(billData, ctx.stackId, ctx.db)
            await incrementBillCounter(counter, ctx.db)
            await shareBill(blob, billData, ctx.stack.settings ?? {})
          } catch (err) {
            onError(
              err instanceof Error ? err.message : 'Bill generation failed.',
            )
          }
          break
        }
        default:
          console.warn('Action not yet implemented:', action.type)
      }
    } catch (e) {
      console.warn('Action failed:', action.type, e)
      toast(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }
}
