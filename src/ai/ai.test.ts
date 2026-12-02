import fc from 'fast-check'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AI_NOT_CONFIGURED_MESSAGE, AIDailyCapError, AINotConfiguredError, callAI } from './client'
import type { Patch } from '../data/db'
import { stackArbitrary } from '../engine/engine.test'
import type { Component, Field, Question } from '../schema/stack'
import { PatchWithInverseSchema } from './validate'

// Re-exported so the property tests in this file (tasks 9.2-9.6) share one
// stack generator with the card-engine and local-data suites (DS-TST).
export { stackArbitrary }

// ── Shared leaf generators (bounded alphabets, never filtered) ───────────────

const nameArbitrary = fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,9}$/)
const shortText = fc.stringMatching(/^[A-Za-z0-9 ]{0,20}$/)
const titleArbitrary = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 ]{0,19}$/)
const formulaExpr = fc.constantFrom('1 + 2', 'price - advance', '2 * (3 + 4)', 'count()')

const fieldArbitrary: fc.Arbitrary<Field> = fc.oneof(
  fc.record({
    type: fc.constantFrom('text' as const, 'number' as const, 'money' as const, 'date' as const, 'checkbox' as const, 'photo' as const),
    name: nameArbitrary,
  }),
  fc.record({
    type: fc.constant('dropdown' as const),
    name: nameArbitrary,
    options: fc.array(shortText, { maxLength: 5 }),
  }),
  fc.record({ type: fc.constant('formula' as const), name: nameArbitrary, expr: formulaExpr }),
) as fc.Arbitrary<Field>

const componentArbitrary: fc.Arbitrary<Component> = fc.oneof(
  fc.record({ type: fc.constant('text' as const), content: shortText }),
  fc.record({ type: fc.constant('textInput' as const), field: nameArbitrary }),
  fc.record({ type: fc.constant('numberInput' as const), field: nameArbitrary }),
  fc.record({ type: fc.constant('datePicker' as const), field: nameArbitrary }),
  fc.record({
    type: fc.constant('button' as const),
    label: shortText,
    actions: fc.array(
      fc.record({ type: fc.constant('goto' as const), card: nameArbitrary }),
      { maxLength: 3 },
    ),
  }),
  fc.record({ type: fc.constant('table' as const), from: nameArbitrary, columns: fc.array(nameArbitrary, { maxLength: 4 }) }),
)

const questionArbitrary: fc.Arbitrary<Question> = fc.record({
  id: nameArbitrary,
  label: titleArbitrary,
  from: nameArbitrary,
})

// ── patchArbitrary (DS-TST, REQ-8.6) ─────────────────────────────────────────
// Each arm builds a forward patch and its inverse together, so every pair is
// structurally valid by construction. No `.filter`.
// Note: the app's real inverse of addComponent is removeComponent (the AI prompt uses it). This generator
// keeps an updateComponent inverse, which is enough for the structural properties below.

export interface PatchPair {
  patch: Patch
  inversePatch: Patch
}

export const patchArbitrary: fc.Arbitrary<PatchPair> = fc.oneof(
  // addField <-> removeField
  fc
    .record({ collectionName: nameArbitrary, field: fieldArbitrary })
    .map(({ collectionName, field }): PatchPair => ({
      patch: { type: 'addField', collectionName, field },
      inversePatch: { type: 'removeField', collectionName, fieldName: field.name },
    })),
  // removeField <-> addField
  fc
    .record({ collectionName: nameArbitrary, field: fieldArbitrary })
    .map(({ collectionName, field }): PatchPair => ({
      patch: { type: 'removeField', collectionName, fieldName: field.name },
      inversePatch: { type: 'addField', collectionName, field },
    })),
  // renameCard <-> renameCard (titles swapped)
  fc
    .record({ cardId: nameArbitrary, newTitle: titleArbitrary, oldTitle: titleArbitrary })
    .map(({ cardId, newTitle, oldTitle }): PatchPair => ({
      patch: { type: 'renameCard', cardId, newTitle, oldTitle },
      inversePatch: { type: 'renameCard', cardId, newTitle: oldTitle, oldTitle: newTitle },
    })),
  // addComponent <-> updateComponent (see note above)
  fc
    .record({ cardId: nameArbitrary, component: componentArbitrary, previous: componentArbitrary })
    .map(({ cardId, component, previous }): PatchPair => ({
      patch: { type: 'addComponent', cardId, component },
      inversePatch: { type: 'updateComponent', cardId, componentIndex: 0, component: previous, previous: component },
    })),
  // updateComponent <-> updateComponent (components swapped)
  fc
    .record({
      cardId: nameArbitrary,
      componentIndex: fc.nat({ max: 5 }),
      component: componentArbitrary,
      previous: componentArbitrary,
    })
    .map(({ cardId, componentIndex, component, previous }): PatchPair => ({
      patch: { type: 'updateComponent', cardId, componentIndex, component, previous },
      inversePatch: { type: 'updateComponent', cardId, componentIndex, component: previous, previous: component },
    })),
  // setFormula <-> setFormula (expressions swapped)
  fc
    .record({ collectionName: nameArbitrary, fieldName: nameArbitrary, expr: formulaExpr, previousExpr: formulaExpr })
    .map(({ collectionName, fieldName, expr, previousExpr }): PatchPair => ({
      patch: { type: 'setFormula', collectionName, fieldName, expr, previousExpr },
      inversePatch: { type: 'setFormula', collectionName, fieldName, expr: previousExpr, previousExpr: expr },
    })),
  // addQuestion <-> removeQuestion
  questionArbitrary.map((question): PatchPair => ({
    patch: { type: 'addQuestion', question },
    inversePatch: { type: 'removeQuestion', questionId: question.id, question },
  })),
)

// ── maliciousJsonArbitrary (DS-TST, REQ-8.6) ─────────────────────────────────
// Each arm is invalid by construction, never a filtered valid schema.
// Valid stacks need `cards` to be a non-empty array and `schemaVersion` etc.,
// so these shapes cannot pass StackSchema; none is a non-empty patch array.

export const maliciousJsonArbitrary: fc.Arbitrary<unknown> = fc.oneof(
  fc.string(), // random strings (bare strings are never a Stack or patch array)
  fc.constant(null),
  fc.constant(undefined),
  fc.constant({}), // empty object, every required field missing
  fc.record({ name: fc.integer(), cards: fc.string() }), // wrong field types
  fc.record({ schemaVersion: fc.string(), name: fc.boolean(), version: fc.string() }), // wrong types
  fc.record({ name: titleArbitrary, version: fc.nat() }), // required fields missing (no cards/collections)
  fc.array(fc.record({ type: fc.constant('nope'), x: fc.integer() }), { minLength: 1, maxLength: 3 }), // unknown patch types
  fc.integer(),
  fc.boolean(),
)

// ── Sanity checks for the arbitraries themselves ─────────────────────────────

describe('ai test arbitraries', () => {
  it('patchArbitrary yields schema-valid patch/inverse pairs', () => {
    fc.assert(
      fc.property(patchArbitrary, ({ patch, inversePatch }) => {
        const result = PatchWithInverseSchema.safeParse({ ...patch, inverse: inversePatch })
        expect(result.success).toBe(true)
      }),
      { numRuns: 100 },
    )
  })
})

describe('storefront-aware AI validation', () => {
  const product = {
    id: 'p1',
    name: 'Tea',
    description: '',
    priceMinorUnits: 1000,
    category: 'Drinks',
    available: true,
  }
  const previous = { ...product, priceMinorUnits: 900 }

  it('accepts an updateProduct patch with its inverse and rejects a negative price', () => {
    const inverse = { type: 'updateProduct', productId: 'p1', product: previous, previous: product }
    const ok = PatchWithInverseSchema.safeParse({
      type: 'updateProduct', productId: 'p1', product, previous, inverse,
    })
    expect(ok.success).toBe(true)
    const bad = PatchWithInverseSchema.safeParse({
      type: 'updateProduct', productId: 'p1',
      product: { ...product, priceMinorUnits: -1 }, previous, inverse,
    })
    expect(bad.success).toBe(false)
  })

  it('accepts a setStorefront patch and rejects duplicate product ids', () => {
    const storefront = {
      shopName: 'Shop', themeId: 'default', currency: 'INR', whatsapp: '9999999999',
      products: [product],
    }
    const inverse = { type: 'setStorefront', previous: storefront }
    expect(
      PatchWithInverseSchema.safeParse({ type: 'setStorefront', storefront, inverse }).success,
    ).toBe(true)
    const dup = { ...storefront, products: [product, product] }
    expect(
      PatchWithInverseSchema.safeParse({ type: 'setStorefront', storefront: dup, inverse }).success,
    ).toBe(false)
  })
})

describe('AI not-configured and daily-cap messages (REQ-12)', () => {
  const req = { mode: 'create' as const, message: 'hi' }
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('makes no request and reports not configured when the URL is unset', async () => {
    vi.stubEnv('VITE_AI_API_URL', '')
    vi.stubEnv('VITE_API_URL', '')
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const err = await callAI(req, 't').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AINotConfiguredError)
    expect((err as Error).message).toBe(AI_NOT_CONFIGURED_MESSAGE)
    expect(f).not.toHaveBeenCalled()
  })

  it('maps the route not-configured response without "AI request failed"', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'ai_not_configured' }), { status: 503 })))
    const err = await callAI(req, 't').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AINotConfiguredError)
    expect((err as Error).message).not.toContain('AI request failed')
  })

  it('maps the daily cap response', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'ai_daily_cap' }), { status: 429 })))
    await expect(callAI(req, 't')).rejects.toBeInstanceOf(AIDailyCapError)
  })
})
