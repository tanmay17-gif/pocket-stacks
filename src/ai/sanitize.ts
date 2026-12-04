/**
 * Rules applied to what the AI returns, after validation and before anything is saved:
 *  - A phone number the AI made up is removed. A WhatsApp number stays only if the user typed it in the message
 *    or the stack already had it.
 *  - The currency is INR unless the user's words point to another one (or the stack already uses another).
 *  - The theme is always one of the five canonical ids. Old ids map to their new ids, unknown ids fall back.
 *  - A product's photo link (imageId) is never taken from the AI. A product whose id the stack already had keeps
 *    its own imageId. Any other imageId is removed.
 *  - The storefront cover (coverImageId) is never taken from the AI. The stack's existing cover is kept on edit.
 * Pure functions, no network, no storage.
 */
import type { Product, Stack, Storefront } from '../schema/stack'
import { resolveCanonicalThemeId } from '../storefront/theme/themes'
import type { PatchWithInverse } from './validate'

export const DEFAULT_CURRENCY = 'INR'

// ── Phone numbers ────────────────────────────────────────────────────────────

const digitsOf = (s: string): string => s.replace(/\D/g, '')

/** Digit strings of the phone-like parts of the message (7 or more digits). */
function numbersIn(message: string): string[] {
  const tokens = message.match(/\+?\d[\d\s().-]{5,}\d/g) ?? []
  return tokens.map(digitsOf).filter((d) => d.length >= 7)
}

/** True when `value` is a number the user wrote. "98765 43210" in the message allows "919876543210". */
export function numberAppearsIn(value: string, message: string): boolean {
  const d = digitsOf(value)
  if (d.length < 7) return false
  return numbersIn(message).some((t) => d === t || d.endsWith(t) || t.endsWith(d))
}

/** The number to keep: the AI's if the user typed it or the stack had it, else what the stack had, else "". */
export function keepWhatsapp(value: string, message: string, existing: string | undefined): string {
  // An empty answer keeps the number the stack already had. Clearing it is done by hand in SHOP.
  if (value === '') return existing ?? ''
  if (existing && digitsOf(value) === digitsOf(existing)) return value
  if (numberAppearsIn(value, message)) return value
  return existing ?? ''
}

// ── Currency ─────────────────────────────────────────────────────────────────

const CURRENCY_WORDS: Record<string, RegExp> = {
  INR: /₹|\brs\.?\b|\brupees?\b|\binr\b/i,
  USD: /\$|\bdollars?\b|\busd\b/i,
  EUR: /€|\beuros?\b|\beur\b/i,
  GBP: /£|\bpounds?\b|\bsterling\b|\bgbp\b/i,
  AED: /\bdirhams?\b|\baed\b/i,
  JPY: /¥|\byen\b|\bjpy\b/i,
  SGD: /\$|\bsgd\b|\bsingapore dollars?\b/i,
  AUD: /\$|\baud\b|\baustralian dollars?\b/i,
  CAD: /\$|\bcad\b|\bcanadian dollars?\b/i,
  NZD: /\$|\bnzd\b/i,
  HKD: /\$|\bhkd\b/i,
}

/** True when the user's words point to this currency (its code, name or symbol). */
export function mentionsCurrency(message: string, code: string): boolean {
  const c = code.toUpperCase()
  if (new RegExp(`\\b${c}\\b`, 'i').test(message)) return true
  return CURRENCY_WORDS[c]?.test(message) ?? false
}

/** INR unless the user's words say otherwise. A currency the stack already had is kept. */
export function keepCurrency(value: string, message: string, existing: string | undefined): string {
  const code = value.toUpperCase()
  if (code === DEFAULT_CURRENCY) return value
  if (existing && existing.toUpperCase() === code) return value
  if (mentionsCurrency(message, code)) return value
  return existing ?? DEFAULT_CURRENCY
}

// ── Applying the rules ───────────────────────────────────────────────────────

export interface SanitizeContext {
  /** The user's message, as typed. */
  message: string
  /** The current stack (edit mode). */
  stack?: Stack | undefined
}

/** Puts back the imageId the stack had for this product id, or removes the key. The AI never sets it. */
function fixProductImage(p: Product, existing: readonly Product[] | undefined): Product {
  const { imageId: _invented, ...rest } = p
  const kept = existing?.find((e) => e.id === p.id)?.imageId
  return kept === undefined ? rest : { ...rest, imageId: kept }
}

function fixStorefront(sf: Storefront, ctx: SanitizeContext, existing: Storefront | undefined, settings: Stack['settings']): Storefront {
  const { coverImageId: _invented, ...rest } = sf
  const cover = existing?.coverImageId
  return {
    ...rest,
    ...(cover !== undefined ? { coverImageId: cover } : {}),
    themeId: resolveCanonicalThemeId(sf.themeId),
    whatsapp: keepWhatsapp(sf.whatsapp, ctx.message, existing?.whatsapp || settings?.whatsapp || undefined),
    currency: keepCurrency(sf.currency, ctx.message, existing?.currency ?? settings?.currency),
    products: sf.products.map((p) => fixProductImage(p, existing?.products)),
  }
}

/** A created stack: no invented number, currency INR unless the user said otherwise. */
export function sanitizeCreatedStack(stack: Stack, message: string): Stack {
  const ctx: SanitizeContext = { message }
  const out: Stack = structuredClone(stack)
  if (out.settings?.whatsapp !== undefined) {
    const kept = keepWhatsapp(out.settings.whatsapp, message, undefined)
    if (kept === '') delete out.settings.whatsapp
  }
  if (out.settings?.currency !== undefined) {
    out.settings.currency = keepCurrency(out.settings.currency, message, undefined)
  }
  if (out.storefront) out.storefront = fixStorefront(out.storefront, ctx, undefined, undefined)
  if (!out.settings?.currency) {
    out.settings = { ...out.settings, currency: out.storefront?.currency ?? DEFAULT_CURRENCY }
  }
  return out
}

/** Edit patches: a setStorefront patch cannot bring in a made-up number or an unrequested currency. */
export function sanitizePatches(patches: PatchWithInverse[], ctx: SanitizeContext): PatchWithInverse[] {
  const current = ctx.stack?.storefront
  const settings = ctx.stack?.settings
  const fix = (sf: Storefront | undefined): Storefront | undefined =>
    sf ? fixStorefront(sf, ctx, current, settings) : sf
  return patches.map((p) => {
    const out = structuredClone(p)
    if (out.type === 'setStorefront') {
      if (out.storefront) out.storefront = fix(out.storefront)
      if (out.previous) out.previous = fix(out.previous)
    }
    if (out.type === 'updateProduct') {
      out.product = fixProductImage(out.product, current?.products)
      out.previous = fixProductImage(out.previous, current?.products)
    }
    if (out.inverse.type === 'setStorefront') {
      if (out.inverse.storefront) out.inverse.storefront = fix(out.inverse.storefront)
      if (out.inverse.previous) out.inverse.previous = fix(out.inverse.previous)
    }
    if (out.inverse.type === 'updateProduct') {
      out.inverse.product = fixProductImage(out.inverse.product, current?.products)
      out.inverse.previous = fixProductImage(out.inverse.previous, current?.products)
    }
    return out
  })
}

export function sanitizeAIResult(
  result: Stack | PatchWithInverse[],
  ctx: SanitizeContext,
): Stack | PatchWithInverse[] {
  return Array.isArray(result) ? sanitizePatches(result, ctx) : sanitizeCreatedStack(result, ctx.message)
}
