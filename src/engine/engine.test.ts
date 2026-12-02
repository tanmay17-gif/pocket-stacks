import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { StackSchema, type Component, type Field, type Stack } from '../schema/stack'
import { CardRenderer } from './CardRenderer'
import type { Navigation } from './useNavigation'
import { FormulaError, evalFormula, parseFormula, type ASTNode, type Context } from './formula'

// ── Stack arbitraries (DS-TST-002) ───────────────────────────────────────────
// All limits are respected inside the arbitraries so StackSchema.parse rarely rejects.

const str = (max = 20) => fc.string({ maxLength: max })
const name = fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,9}$/)

const actionArbitrary = fc.oneof(
  fc.record({ type: fc.constant('goto' as const), card: str() }),
  fc.record({ type: fc.constant('save' as const), collection: str() }),
  fc.record({ type: fc.constant('update' as const), collection: str(), id: str() }),
  fc.record({ type: fc.constant('delete' as const), collection: str(), id: str() }),
  fc.record({ type: fc.constant('set' as const), field: str(), value: str() }),
  fc.record({ type: fc.constant('calculate' as const), formula: str(), into: str() }),
  fc.record({ type: fc.constant('message' as const), template: str() }),
  fc.record({ type: fc.constant('makePdf' as const), template: str() }),
  fc.record({ type: fc.constant('share' as const), what: fc.constantFrom('stack' as const, 'card' as const) }),
  fc.record({ type: fc.constant('sendOrder' as const), collection: str() }),
  fc.record({ type: fc.constant('scanQr' as const), into: str() }),
  fc.record({ type: fc.constant('exportBackup' as const) }),
)

const leafComponentArbitrary: fc.Arbitrary<Component> = fc.oneof(
  fc.record({ type: fc.constant('text' as const), content: str(100) }),
  fc.record({ type: fc.constant('textInput' as const), field: str(), placeholder: fc.option(str(), { nil: undefined }) }),
  fc.record({ type: fc.constant('numberInput' as const), field: str(), placeholder: fc.option(str(), { nil: undefined }) }),
  fc.record({ type: fc.constant('datePicker' as const), field: str() }),
  fc.record({ type: fc.constant('dropdown' as const), field: str() }),
  fc.record({ type: fc.constant('checkbox' as const), field: str(), label: fc.option(str(), { nil: undefined }) }),
  fc.record({
    type: fc.constant('button' as const),
    label: str(50),
    actions: fc.array(actionArbitrary, { maxLength: 4 }),
  }),
  fc.record({
    type: fc.constant('list' as const),
    from: str(),
    card: str(),
    limit: fc.option(fc.integer({ min: 0, max: 500 }), { nil: undefined }),
  }),
  fc.record({ type: fc.constant('table' as const), from: str(), columns: fc.array(str(), { maxLength: 6 }) }),
  fc.record({ type: fc.constant('image' as const), src: str(100), alt: fc.option(str(), { nil: undefined }) }),
  fc.record({ type: fc.constant('photo' as const), field: str() }),
  fc.record({
    type: fc.constant('chart' as const),
    from: str(),
    x: str(),
    y: str(),
    kind: fc.constantFrom('bar' as const, 'line' as const),
  }),
  fc.record({
    type: fc.constant('timer' as const),
    label: fc.option(str(), { nil: undefined }),
    durationField: fc.option(str(), { nil: undefined }),
  }),
  fc.record({ type: fc.constant('qr' as const), value: str(100) }),
  fc.record({ type: fc.constant('form' as const), collection: str(), fields: fc.array(str(), { maxLength: 6 }) }),
)

const componentArbitrary: fc.Arbitrary<Component> = fc.letrec<{ component: Component }>((tie) => ({
  component: fc.oneof(
    { maxDepth: 2, depthIdentifier: 'component' },
    leafComponentArbitrary,
    fc.record({
      type: fc.constant('container' as const),
      components: fc.array(tie('component'), { maxLength: 4 }),
    }),
  ),
})).component

const fieldBase = { name, label: fc.option(str(), { nil: undefined }), required: fc.option(fc.boolean(), { nil: undefined }) }

const fieldArbitrary: fc.Arbitrary<Field> = fc.oneof(
  fc.record({ type: fc.constantFrom('text' as const, 'number' as const, 'money' as const, 'date' as const, 'checkbox' as const, 'photo' as const), ...fieldBase }),
  fc.record({ type: fc.constant('dropdown' as const), ...fieldBase, options: fc.array(str(), { maxLength: 6 }) }),
  fc.record({
    type: fc.constant('formula' as const),
    ...fieldBase,
    expr: fc.constantFrom('1 + 2', 'price - advance', 'if(1, 2, 3)', 'count()', '2 * (3 + 4)'),
  }),
) as fc.Arbitrary<Field>

const collectionsArbitrary = fc.dictionary(
  fc.stringMatching(/^c_[a-z0-9]{1,8}$/),
  fc.record({ fields: fc.array(fieldArbitrary, { maxLength: 6 }) }),
  { maxKeys: 3 },
)

const cardArbitrary = fc.record({
  id: fc.string({ minLength: 1, maxLength: 10 }),
  title: fc.string({ minLength: 1, maxLength: 50 }),
  components: fc.array(componentArbitrary, { maxLength: 8 }),
})

const questionArbitrary = fc.record({
  id: fc.string({ minLength: 1, maxLength: 10 }),
  label: fc.string({ minLength: 1, maxLength: 30 }),
  from: fc.string({ minLength: 1, maxLength: 10 }),
  where: fc.option(str(), { nil: undefined }),
  sort: fc.option(fc.record({ field: str(), dir: fc.constantFrom('asc' as const, 'desc' as const) }), { nil: undefined }),
  total: fc.option(str(), { nil: undefined }),
})

const settingsArbitrary = fc.record({
  shopName: fc.option(str(), { nil: undefined }),
  currency: fc.option(fc.stringMatching(/^[A-Z]{3}$/), { nil: undefined }),
  whatsapp: fc.option(fc.string({ maxLength: 20 }), { nil: undefined }),
  billNote: fc.option(str(), { nil: undefined }),
})

export const stackArbitrary: fc.Arbitrary<Stack> = fc
  .record({
    schemaVersion: fc.constant(1),
    name: fc.string({ minLength: 1, maxLength: 50 }),
    version: fc.integer({ min: 1, max: 1000 }),
    collections: collectionsArbitrary,
    cards: fc.array(cardArbitrary, { minLength: 1, maxLength: 5 }),
    questions: fc.array(questionArbitrary, { maxLength: 5 }),
    settings: fc.option(settingsArbitrary, { nil: undefined }),
  })
  .map((raw) => StackSchema.safeParse(raw))
  .filter((r) => r.success)
  .map((r) => r.data as Stack)

const stubNavigation: Navigation = {
  currentCardId: 'home',
  goto: () => {},
  back: () => {},
  canGoBack: false,
}

// ── Formula arbitraries (DS-TST-003 / 004) ───────────────────────────────────

const baseCtx: Context = { fields: {}, records: [], now: new Date('2025-01-01') }

function astToString(node: ASTNode): string {
  switch (node.kind) {
    case 'num':
      return node.value < 0 ? `(${node.value})` : String(node.value)
    case 'binop':
      return `(${astToString(node.left)} ${node.op} ${astToString(node.right)})`
    default:
      throw new Error(`astToString: unsupported node ${node.kind}`)
  }
}

const nonZeroInt = fc.integer({ min: -1000, max: 1000 }).filter((n) => n !== 0)
const numArbitrary: fc.Arbitrary<ASTNode> = nonZeroInt.map((value) => ({ kind: 'num', value }))

const astArbitrary: fc.Arbitrary<ASTNode> = fc.letrec<{ node: ASTNode }>((tie) => ({
  node: fc.oneof(
    { maxDepth: 4, depthIdentifier: 'ast' },
    numArbitrary,
    fc
      .tuple(tie('node'), fc.constantFrom('+', '-', '*'), tie('node'))
      .map(([left, op, right]): ASTNode => ({ kind: 'binop', op, left, right })),
    fc
      .tuple(tie('node'), numArbitrary)
      .map(([left, right]): ASTNode => ({ kind: 'binop', op: '/', left, right })),
  ),
})).node

const validExprArbitrary = astArbitrary.map(astToString)

const invalidExprArbitrary = fc.oneof(
  fc.constant(''),
  fc.constant('unknown_fn()'),
  fc.constant('((1 + 2'),
  fc.string({ minLength: 501, maxLength: 600 }),
  fc
    .tuple(fc.stringMatching(/^[0-9 +]{0,5}$/), fc.constantFrom('@', '#', '$', '%', '^', '&', '~', '`', ';', '{', '}', '[', ']', '|', '\\', '?'))
    .map(([prefix, bad]) => `${prefix}${bad}`),
)

// ── Properties ───────────────────────────────────────────────────────────────

describe('card-engine properties', () => {
  it('renders every card of every valid stack without throwing', () => {
    fc.assert(
      fc.property(stackArbitrary, (stack) => {
        for (const card of stack.cards) {
          expect(() =>
            renderToStaticMarkup(
              createElement(CardRenderer, {
                card,
                stack,
                navigation: stubNavigation,
                records: [],
                setRecords: () => {},
              }),
            ),
          ).not.toThrow()
        }
      }),
      { numRuns: 100 },
    )
  })

  it('evaluates valid numeric expressions without throwing', () => {
    fc.assert(
      fc.property(validExprArbitrary, (expr) => {
        expect(() => evalFormula(expr, baseCtx)).not.toThrow()
      }),
      { numRuns: 50 },
    )
  })

  it('rejects invalid expressions with FormulaError only', () => {
    fc.assert(
      fc.property(invalidExprArbitrary, (expr) => {
        let threw: unknown
        try {
          parseFormula(expr)
        } catch (e) {
          threw = e
        }
        expect(threw).toBeInstanceOf(FormulaError)
      }),
      { numRuns: 50 },
    )
  })
})
