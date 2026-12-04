import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'
import { loadStack, StackSchema, StorefrontSchema } from './stack'

const card = (i: number, components: unknown[] = []) => ({
  id: `c${i}`,
  title: `Card ${i}`,
  components,
})
const base = () => ({
  schemaVersion: 1,
  name: 'T',
  version: 1,
  collections: {},
  cards: [card(0)],
  questions: [],
})

describe('StackSchema', () => {
  it('parses a maximal synthetic stack', () => {
    const fields = Array.from({ length: 40 }, (_, i) => ({
      name: `f${i}`,
      type: 'text',
    }))
    const collections = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`col${i}`, { fields }]),
    )
    const stack = {
      ...base(),
      collections,
      cards: Array.from({ length: 30 }, (_, i) => card(i)),
      questions: Array.from({ length: 20 }, (_, i) => ({
        id: `q${i}`,
        label: 'Q',
        from: 'col0',
      })),
    }
    expect(() => loadStack(stack)).not.toThrow()
  })

  it('rejects 31 cards', () => {
    const s = { ...base(), cards: Array.from({ length: 31 }, (_, i) => card(i)) }
    expect(() => StackSchema.parse(s)).toThrow(ZodError)
  })

  it('rejects unknown component type', () => {
    const s = { ...base(), cards: [card(0, [{ type: 'video' }])] }
    expect(() => StackSchema.parse(s)).toThrow(ZodError)
  })

  it('rejects unknown action type', () => {
    const s = {
      ...base(),
      cards: [
        card(0, [{ type: 'button', label: 'x', actions: [{ type: 'fly' }] }]),
      ],
    }
    expect(() => StackSchema.parse(s)).toThrow(ZodError)
  })

  it('rejects an invalid formula field', () => {
    const s = {
      ...base(),
      collections: {
        a: { fields: [{ name: 'f', type: 'formula', expr: '((1 +' }] },
      },
    }
    expect(() => StackSchema.parse(s)).toThrow(ZodError)
  })

  it('accepts nested containers', () => {
    const s = {
      ...base(),
      cards: [
        card(0, [
          { type: 'container', components: [{ type: 'text', content: 'hi' }] },
        ]),
      ],
    }
    expect(() => StackSchema.parse(s)).not.toThrow()
  })

  it('rejects stacks of 200 KB or more', () => {
    const text = { type: 'text', content: 'x'.repeat(500) }
    const s = {
      ...base(),
      cards: Array.from({ length: 30 }, (_, i) =>
        card(i, Array.from({ length: 40 }, () => text)),
      ),
    }
    expect(() => StackSchema.parse(s)).toThrow(ZodError)
  })

  it('loadStack throws ZodError when schemaVersion is missing', () => {
    expect(() => loadStack({ name: 'x' })).toThrow(ZodError)
  })
})

describe('Storefront coverImageId', () => {
  const sf = (coverImageId?: unknown) => ({
    shopName: 'S',
    themeId: 'warm-bakery',
    currency: 'INR',
    whatsapp: '',
    products: [],
    ...(coverImageId === undefined ? {} : { coverImageId }),
  })
  const id = 'abcdefghijklmnopqrstuv'

  /** **Validates: Requirements 3.1, 3.2, 8.9** */
  it('accepts a valid id and an absent id', () => {
    expect(StorefrontSchema.parse(sf(id)).coverImageId).toBe(id)
    expect(StorefrontSchema.parse(sf()).coverImageId).toBeUndefined()
  })

  it.each([
    'https://example.com/a.png',
    'data:image/png;base64,AAAA',
    'short',
    'a'.repeat(65),
  ])('rejects %s', (bad) => {
    expect(() => StorefrontSchema.parse(sf(bad))).toThrow(ZodError)
  })
})
