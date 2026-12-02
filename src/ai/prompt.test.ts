import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { buildSystemPrompt, buildUserContent } from '../../infra/handler'
import { AIRequestBodySchema } from '../../infra/handler'
import { EXAMPLE_STACK, PATCH_DOCS, stackFormatText } from '../../infra/promptFormat'
import { PatchSchema } from '../data/db'
import { applyPatchToStack } from '../data/versionHistory'
import { StackSchema } from '../schema/stack'
import { buildRepairInfo, MAX_REPAIR_ERRORS, MAX_REPAIR_OUTPUT_LENGTH, summarizeIssues } from './repair'
import { fetchAndValidate, PatchWithInverseSchema } from './validate'

const base = StackSchema.parse(EXAMPLE_STACK)

describe('example stack in the prompt', () => {
  it('passes StackSchema without changes', () => {
    const r = StackSchema.safeParse(EXAMPLE_STACK)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toEqual(EXAMPLE_STACK)
  })
  it('refers only to cards, collections and fields that exist', () => {
    const cardIds = new Set(base.cards.map((c) => c.id))
    const fields = (c: string) => new Set(base.collections[c]!.fields.map((f) => f.name))
    for (const card of base.cards) {
      for (const comp of card.components) {
        if (comp.type === 'form') for (const f of comp.fields) expect(fields(comp.collection).has(f)).toBe(true)
        if (comp.type === 'table') for (const f of comp.columns) expect(fields(comp.from).has(f)).toBe(true)
        if (comp.type === 'button') {
          for (const a of comp.actions) {
            if (a.type === 'goto') expect(cardIds.has(a.card)).toBe(true)
            if (a.type === 'save') expect(base.collections[a.collection]).toBeDefined()
          }
        }
      }
    }
  })
})

describe('patch examples in the prompt', () => {
  it('every example passes the patch schema, inverse included', () => {
    for (const d of PATCH_DOCS) {
      expect(PatchWithInverseSchema.safeParse(d.example).success, d.type).toBe(true)
      expect(PatchSchema.safeParse(d.example.inverse).success, `${d.type} inverse`).toBe(true)
      expect(d.example.type).toBe(d.type)
    }
  })
  it('the whole example array passes as an edit response', () => {
    expect(z.array(PatchWithInverseSchema).safeParse(PATCH_DOCS.map((d) => d.example)).success).toBe(true)
  })
  it('documents exactly the patch types the schema accepts', () => {
    const arms = (PatchWithInverseSchema as unknown as { _zod: { def: { options: { shape: { type: { _zod: { def: { values: string[] } } } } }[] } } })
      ._zod.def.options
    const schemaTypes = arms.map((o) => o.shape.type._zod.def.values[0]).sort()
    expect(PATCH_DOCS.map((d) => d.type).sort()).toEqual(schemaTypes)
  })
  it('each patch changes the example stack into a valid stack and its inverse restores it exactly', () => {
    for (const d of PATCH_DOCS) {
      const { inverse, ...forward } = d.example
      const changed = applyPatchToStack(base, forward as never)
      expect(StackSchema.safeParse(changed).success, d.type).toBe(true)
      expect(changed, `${d.type} changes something`).not.toEqual(base)
      const restored = applyPatchToStack(changed, inverse as never)
      expect(restored, `${d.type} inverse`).toEqual(base)
    }
  })
})

describe('system prompts', () => {
  const create = buildSystemPrompt('create')
  const edit = buildSystemPrompt('edit')
  it('state the required top-level keys, field types, components, actions and limits', () => {
    for (const p of [create, edit]) {
      expect(p).toMatch(/schemaVersion: integer/)
      expect(p).toMatch(/version: integer/)
      for (const t of ['text', 'number', 'money', 'date', 'dropdown', 'checkbox', 'photo', 'formula']) {
        expect(p).toContain(`{ type: "${t}", name:`)
      }
      for (const t of ['textInput', 'numberInput', 'datePicker', 'button', 'list', 'table', 'container', 'image', 'chart', 'timer', 'qr', 'form']) {
        expect(p).toContain(`{ type: "${t}",`)
      }
      for (const t of ['goto', 'save', 'update', 'delete', 'set', 'calculate', 'message', 'makePdf', 'share', 'sendOrder', 'scanQr', 'exportBackup']) {
        expect(p).toContain(`{ type: "${t}"`)
      }
      expect(p).toContain('cards: Card[] (1-30 items)')
      expect(p).toContain('products: Product[] (max 50 items)')
      expect(p).toContain('priceMinorUnits: integer (>=0)')
      expect(p).toContain('currency: string (exactly 3 chars)')
      expect(p).toContain('At most 10 collections')
      expect(p).toContain('200 KB')
    }
  })
  it('create asks for one Stack object and shows the example', () => {
    expect(create).toContain('complete Stack')
    expect(create).toContain(JSON.stringify(EXAMPLE_STACK))
    expect(create).not.toContain('PATCH FORMAT')
  })
  it('edit lists every patch type with its inverse and an example', () => {
    expect(edit).toContain('PATCH FORMAT')
    for (const d of PATCH_DOCS) {
      expect(edit).toContain(`- ${d.type}: ${d.shape}`)
      expect(edit).toContain(JSON.stringify(d.example))
    }
  })
  it('follow the schema: a changed limit shows up in the text', () => {
    // Generated text must match the schema text for a limit that is easy to check.
    expect(stackFormatText()).toContain(`${'questions'}: Question[] (max 20 items)`)
  })
})

describe('repair attempt', () => {
  const issues = [
    { path: ['cards', 0, 'components', 2, 'type'], message: 'Invalid input' },
    { path: [], message: 'Bad' },
  ]
  it('summarizes validation errors as short path lines', () => {
    expect(summarizeIssues(issues)).toEqual(['cards.0.components.2.type: Invalid input', '(top level): Bad'])
    const many = Array.from({ length: 50 }, (_, i) => ({ path: [i], message: 'x'.repeat(1000) }))
    expect(summarizeIssues(many)).toHaveLength(MAX_REPAIR_ERRORS)
    expect(summarizeIssues(many)[0]!.length).toBeLessThanOrEqual(300)
  })
  it('caps the previous output', () => {
    expect(buildRepairInfo({ a: 'x'.repeat(100_000) }, []).previousOutput.length).toBe(MAX_REPAIR_OUTPUT_LENGTH)
  })
  it('puts the original request, the bad answer and the errors in the model input', () => {
    const repair = buildRepairInfo({ name: 'x' }, issues)
    const body = AIRequestBodySchema.parse({ mode: 'create', message: 'a tea stall', repair })
    const content = buildUserContent(body)
    expect(content).toContain('a tea stall')
    expect(content).toContain('{"name":"x"}')
    expect(content).toContain('- cards.0.components.2.type: Invalid input')
  })
  it('keeps normal requests free of repair text and rejects oversized repair data', () => {
    const body = AIRequestBodySchema.parse({ mode: 'create', message: 'hi' })
    expect(buildUserContent(body)).toBe('hi')
    expect(
      AIRequestBodySchema.safeParse({ mode: 'create', message: 'hi', repair: { previousOutput: 'x'.repeat(40_001), errors: [] } }).success,
    ).toBe(false)
  })
})

describe('repair through the client', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  it('sends the original message, the invalid answer and the errors on the second call, then accepts the fix', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    const bad = { ...EXAMPLE_STACK, cards: [] }
    const bodies: Record<string, unknown>[] = []
    const answers = [bad, EXAMPLE_STACK]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(init.body as string))
        return Response.json(answers.shift())
      }),
    )
    const result = await fetchAndValidate({ mode: 'create', message: 'a tea stall' }, 'tok')
    expect((result as { name: string }).name).toBe('Chai Corner')
    expect(bodies).toHaveLength(2)
    expect(bodies[0]!.repair).toBeUndefined()
    expect(bodies[1]!.message).toBe('a tea stall')
    const repair = bodies[1]!.repair as { previousOutput: string; errors: string[] }
    expect(JSON.parse(repair.previousOutput).cards).toEqual([])
    expect(repair.errors.some((e) => e.startsWith('cards'))).toBe(true)
  })
  it('does not retry a second time', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    const f = vi.fn(async () => Response.json({ nope: true }))
    vi.stubGlobal('fetch', f)
    await expect(fetchAndValidate({ mode: 'create', message: 'x' }, 't')).rejects.toThrow()
    expect(f).toHaveBeenCalledTimes(2)
  })
})
