import { z } from 'zod'
import { PatchSchema, type Patch } from '../data/db'
import {
  ComponentSchema,
  FieldSchema,
  ProductSchema,
  QuestionSchema,
  StorefrontSchema,
  StackSchema,
  type Stack,
} from '../schema/stack'
import { callAI, type AIRequest } from './client'
import { buildRepairInfo } from './repair'
import { sanitizeAIResult } from './sanitize'

// No eval / new Function / innerHTML with AI output anywhere in this file.

export class AIValidationError extends Error {
  readonly zodIssues: z.ZodIssue[]
  constructor(message: string, zodIssues: z.ZodIssue[]) {
    super(message)
    this.zodIssues = zodIssues
    this.name = 'AIValidationError'
  }
}

/** A forward patch plus the patch that undoes it. */
export type PatchWithInverse = Patch & { inverse: Patch }

/**
 * Every Patch arm plus an `inverse` Patch. Unknown keys are stripped on both
 * the forward patch and the inverse (REQ-3.7).
 */
export const PatchWithInverseSchema: z.ZodType<PatchWithInverse> =
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('addField'),
      collectionName: z.string(),
      field: FieldSchema,
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('removeField'),
      collectionName: z.string(),
      fieldName: z.string(),
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('renameCard'),
      cardId: z.string(),
      newTitle: z.string(),
      oldTitle: z.string(),
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('addComponent'),
      cardId: z.string(),
      component: ComponentSchema,
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('updateComponent'),
      cardId: z.string(),
      componentIndex: z.number().int().min(0),
      component: ComponentSchema,
      previous: ComponentSchema,
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('setFormula'),
      collectionName: z.string(),
      fieldName: z.string(),
      expr: z.string(),
      previousExpr: z.string(),
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('addQuestion'),
      question: QuestionSchema,
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('setStorefront'),
      storefront: StorefrontSchema.optional(),
      previous: StorefrontSchema.optional(),
      inverse: PatchSchema,
    }),
    z.object({
      type: z.literal('updateProduct'),
      productId: z.string(),
      product: ProductSchema,
      previous: ProductSchema,
      inverse: PatchSchema,
    }),
  ])

export const PatchArraySchema = z.array(PatchWithInverseSchema).min(1).max(50)

export function validateCreateResponse(raw: unknown): Stack {
  const result = StackSchema.strip().safeParse(raw)
  if (!result.success) {
    throw new AIValidationError('Invalid stack from AI', result.error.issues)
  }
  return result.data
}

export function validateEditResponse(raw: unknown): PatchWithInverse[] {
  const result = PatchArraySchema.safeParse(raw)
  if (!result.success) {
    throw new AIValidationError('Invalid patches from AI', result.error.issues)
  }
  return result.data
}

/** Picks `result` (create) or `patches` (edit) out of the response envelope. */
function unwrap(raw: unknown, mode: 'create' | 'edit'): unknown {
  if (typeof raw !== 'object' || raw === null) return raw
  const key = mode === 'create' ? 'result' : 'patches'
  return key in raw ? (raw as Record<string, unknown>)[key] : raw
}

function validateFor(
  raw: unknown,
  mode: 'create' | 'edit',
): Stack | PatchWithInverse[] {
  const payload = unwrap(raw, mode)
  return mode === 'create'
    ? validateCreateResponse(payload)
    : validateEditResponse(payload)
}

/**
 * One repair attempt. Sends the original request again together with the invalid answer and the validation
 * errors, so the model can fix exactly what failed. Throws AIValidationError if the repaired response is
 * also invalid; never retries again (REQ-3.5).
 */
export async function repairLoop(
  raw: unknown,
  mode: 'create' | 'edit',
  zodError: z.ZodError,
  originalMsg: string,
  stack: Stack | undefined,
  deviceToken: string,
): Promise<Stack | PatchWithInverse[]> {
  const repair = buildRepairInfo(unwrap(raw, mode), zodError.issues)
  const request: AIRequest =
    mode === 'edit' && stack !== undefined
      ? { mode: 'edit', message: originalMsg, stack, repair }
      : { mode: 'create', message: originalMsg, stack, repair }
  const repaired = await callAI(request, deviceToken)
  return validateFor(repaired, mode)
}
export async function fetchAndValidate(
  request: AIRequest,
  deviceToken: string,
): Promise<Stack | PatchWithInverse[]> {
  const raw = await callAI(request, deviceToken)
  let result: Stack | PatchWithInverse[]
  try {
    result = validateFor(raw, request.mode)
  } catch (err) {
    if (!(err instanceof AIValidationError)) throw err
    result = await repairLoop(
      raw,
      request.mode,
      new z.ZodError(err.zodIssues),
      request.message,
      request.stack,
      deviceToken,
    )
  }
  // Last step before anything is saved: no invented phone number, currency INR unless the user said otherwise.
  return sanitizeAIResult(result, { message: request.message, stack: request.stack })
}
