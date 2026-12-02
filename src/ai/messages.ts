/**
 * Plain-English text for the chat. No raw JSON, status codes or error codes ever reach the user.
 */
import { ZodError } from 'zod'
import type { Stack } from '../schema/stack'
import { AI_BUSY_MESSAGE, AI_INVALID_MESSAGE, AI_OFFLINE_MESSAGE, AIError } from './client'
import { OfflineError } from './guard'
import { AIValidationError, type PatchWithInverse } from './validate'

export { AI_BUSY_MESSAGE, AI_INVALID_MESSAGE, AI_NOT_CONFIGURED_MESSAGE, AI_OFFLINE_MESSAGE, AI_RATE_LIMIT_MESSAGE } from './client'

export const GENERIC_ERROR_MESSAGE = 'Something went wrong while applying that change. Nothing was changed.'
export const SHOP_NOTICE = 'Open SHOP to add your WhatsApp number and check the prices before you publish.'

/** True for text that looks like JSON, a status code, an error code or a code-level error name. */
export function looksTechnical(text: string): boolean {
  return (
    /^\s*[{[]/.test(text) ||
    /["']?\b(?:error|status|code)["']?\s*[:=]/i.test(text) ||
    /\bai_[a-z_]+\b/.test(text) ||
    /\b(?:HTTP|status)\s*\d{3}\b/i.test(text) ||
    /\b[45]\d{2}\b.*\b(?:error|failed|unavailable)\b/i.test(text) ||
    /\b(?:ZodError|TypeError|SyntaxError|undefined|NaN|ECONN\w*)\b/.test(text)
  )
}

/** Maps any failure to a short sentence a shop owner can act on. */
export function friendlyErrorText(err: unknown): string {
  if (err instanceof OfflineError) return AI_OFFLINE_MESSAGE
  if (err instanceof AIValidationError || err instanceof ZodError) return AI_INVALID_MESSAGE
  if (err instanceof AIError) return looksTechnical(err.message) ? AI_BUSY_MESSAGE : err.message
  return GENERIC_ERROR_MESSAGE
}

/** What the chat says after a new stack is created. A shop gets a reminder about SHOP. */
export function createdMessage(stack: Stack): string {
  return stack.storefront ? `Created your stack.\n\n${SHOP_NOTICE}` : 'Created your stack.'
}

/** What the chat says after patches are applied. Adding a shop to a stack that had none gets the same reminder. */
export function editedMessage(patches: PatchWithInverse[], before: Stack | undefined): string {
  const base = `Applied ${patches.length} ${patches.length === 1 ? 'patch' : 'patches'}.`
  const addedShop = !before?.storefront && patches.some((p) => p.type === 'setStorefront' && p.storefront !== undefined)
  return addedShop ? `${base}\n\n${SHOP_NOTICE}` : base
}
