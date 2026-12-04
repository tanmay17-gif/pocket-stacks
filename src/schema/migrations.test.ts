import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { CURRENT_SCHEMA_VERSION, migrate } from './migrations'
import { loadStack, StackSchema } from './stack'

const word = fc.stringMatching(/^[a-z][a-z0-9]{0,11}$/)

const settingsArb = fc.record(
  {
    shopName: fc.string({ maxLength: 50 }),
    currency: fc.constantFrom('INR', 'USD', 'EUR'),
    whatsapp: fc.stringMatching(/^[0-9]{0,15}$/),
    billNote: fc.string({ maxLength: 100 }),
  },
  { requiredKeys: [] },
)

const cardArb = fc.record({
  id: word,
  title: fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0),
  components: fc.constant([] as unknown[]),
})

const questionArb = fc.record({
  id: word,
  label: fc.string({ minLength: 1, maxLength: 50 }),
  from: word,
})

/** Valid stacks of an older schema version (1), with no storefront. */
const olderStackArb = fc.record(
  {
    schemaVersion: fc.constant(1),
    name: fc.string({ minLength: 1, maxLength: 50 }),
    version: fc.integer({ min: 1, max: 1000 }),
    collections: fc.dictionary(
      word,
      fc.record({
        fields: fc.array(
          fc.record({ name: word, type: fc.constant('text') }),
          { maxLength: 5 },
        ),
      }),
      { maxKeys: 4 },
    ),
    cards: fc.array(cardArb, { minLength: 1, maxLength: 5 }),
    questions: fc.array(questionArb, { maxLength: 5 }),
    settings: settingsArb,
  },
  { requiredKeys: ['schemaVersion', 'name', 'version', 'collections', 'cards', 'questions'] },
)

describe('Property 4: Schema migration preserves existing data', () => {
  /** **Validates: Requirements 1.9, 1.10, 1.11** */
  it('migrating then validating keeps all existing data and adds no storefront', () => {
    fc.assert(
      fc.property(olderStackArb, (older) => {
        // Precondition: the generated older stack is itself valid.
        expect(() => StackSchema.parse(older)).not.toThrow()
        const original = structuredClone(older)

        const migrated = StackSchema.parse(migrate(older, older.schemaVersion))
        const viaLoad = loadStack(older)

        for (const out of [migrated, viaLoad]) {
          expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
          expect(out.name).toEqual(original.name)
          expect(out.version).toEqual(original.version)
          expect(out.collections).toEqual(original.collections)
          expect(out.cards).toEqual(original.cards)
          expect(out.questions).toEqual(original.questions)
          expect(out.settings).toEqual(original.settings)
          expect(out.storefront).toBeUndefined()
          expect('storefront' in out).toBe(false)
        }
        // Migration does not mutate its input.
        expect(older).toEqual(original)
      }),
      { numRuns: 100 },
    )
  })

  it('migrates a minimal v1 stack without a storefront', () => {
    const out = loadStack({
      schemaVersion: 1,
      name: 'T',
      version: 1,
      collections: {},
      cards: [{ id: 'c0', title: 'Card', components: [] }],
      questions: [],
    })
    expect(out.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(out.storefront).toBeUndefined()
  })
})

describe('v4 to v5 migration', () => {
  /** **Validates: Requirements 3.1, 9.5** */
  it('stamps version 5 and changes no other data', () => {
    const v4 = {
      schemaVersion: 4,
      name: 'Shop',
      version: 2,
      forkedFrom: { name: 'Orig', version: 1 },
      collections: {},
      cards: [{ id: 'c0', title: 'Card', components: [] }],
      questions: [],
      storefront: {
        shopName: 'S',
        themeId: 'warm-bakery',
        currency: 'INR',
        whatsapp: '',
        products: [{ id: 'p1', name: 'Tea', description: '', priceMinorUnits: 100, category: 'x', available: true }],
        copyPermission: true,
      },
    }
    const original = structuredClone(v4)
    const out = migrate(v4, 4) as Record<string, unknown>
    expect(out.schemaVersion).toBe(5)
    expect({ ...out, schemaVersion: 4 }).toEqual(original)
    expect(v4).toEqual(original)
    expect(loadStack(v4).schemaVersion).toBe(5)
  })
})
