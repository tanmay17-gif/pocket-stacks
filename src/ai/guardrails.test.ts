import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXAMPLE_STACK, PATCH_DOCS } from '../../infra/promptFormat'
import { buildSystemPrompt } from '../../infra/handler'
import { StackSchema, type Stack } from '../schema/stack'
import { TryAgainButton } from '../ui/ChatEditor'
import {
  AIBusyError,
  AIDailyCapError,
  AIError,
  AINotConfiguredError,
  AIRateLimitedError,
  RateLimitError,
  callAI,
} from './client'
import { OfflineError } from './guard'
import {
  AI_BUSY_MESSAGE,
  AI_INVALID_MESSAGE,
  AI_NOT_CONFIGURED_MESSAGE,
  AI_OFFLINE_MESSAGE,
  AI_RATE_LIMIT_MESSAGE,
  GENERIC_ERROR_MESSAGE,
  SHOP_NOTICE,
  createdMessage,
  editedMessage,
  friendlyErrorText,
  looksTechnical,
} from './messages'
import { keepCurrency, keepWhatsapp, numberAppearsIn, sanitizeCreatedStack, sanitizePatches } from './sanitize'
import { AIValidationError, fetchAndValidate, type PatchWithInverse } from './validate'

const example = StackSchema.parse(EXAMPLE_STACK)
const withShop = (over: Partial<NonNullable<Stack['storefront']>> = {}, settings: Stack['settings'] = { currency: 'INR' }): Stack => ({
  ...example,
  settings,
  storefront: { ...example.storefront!, ...over },
})

describe('chat messages are plain English', () => {
  it('maps each failure to a fixed sentence', () => {
    expect(friendlyErrorText(new AIBusyError())).toBe(AI_BUSY_MESSAGE)
    expect(friendlyErrorText(new AIRateLimitedError())).toBe(AI_RATE_LIMIT_MESSAGE)
    expect(friendlyErrorText(new AINotConfiguredError())).toBe(AI_NOT_CONFIGURED_MESSAGE)
    expect(friendlyErrorText(new OfflineError())).toBe(AI_OFFLINE_MESSAGE)
    expect(friendlyErrorText(new AIValidationError('Invalid stack from AI', []))).toBe(AI_INVALID_MESSAGE)
    expect(friendlyErrorText(new RateLimitError(30))).toContain('30 seconds')
    expect(friendlyErrorText(new AIDailyCapError())).toMatch(/daily AI limit/)
    expect(friendlyErrorText(new TypeError('x is undefined'))).toBe(GENERIC_ERROR_MESSAGE)
  })

  it('never lets JSON, status codes or error codes through', () => {
    const raw = ['{"error":"AI service unavailable"}', 'ai_not_configured', 'HTTP 502', 'status: 500', '503 Service Unavailable error', 'TypeError: x']
    for (const text of raw) {
      expect(looksTechnical(text), text).toBe(true)
      // Even if some code path puts raw text into an AIError, the chat shows the busy sentence instead.
      expect(friendlyErrorText(new AIError(text)), text).toBe(AI_BUSY_MESSAGE)
    }
    for (const msg of [AI_BUSY_MESSAGE, AI_RATE_LIMIT_MESSAGE, AI_NOT_CONFIGURED_MESSAGE, AI_OFFLINE_MESSAGE, AI_INVALID_MESSAGE, GENERIC_ERROR_MESSAGE]) {
      expect(looksTechnical(msg), msg).toBe(false)
    }
  })

  describe('whatever the server sends back', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    })
    const cases: [string, number, string][] = [
      ['a JSON 502', 502, '{"error":"AI service unavailable"}'],
      ['a plain 500', 500, 'Internal Server Error'],
      ['a 503 with an error code', 503, '{"error":"ai_not_configured_yet"}'],
      ['a 400', 400, '{"error":"Invalid request body"}'],
      ['a 413', 413, '{"error":"payload_too_large"}'],
      ['an HTML 504', 504, '<html>Gateway Timeout</html>'],
    ]
    for (const [name, status, body] of cases) {
      it(`shows a plain sentence for ${name}`, async () => {
        vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
        vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))
        const err = await callAI({ mode: 'create', message: 'hi' }, 't').catch((e: unknown) => e)
        const text = friendlyErrorText(err)
        expect(looksTechnical(text), text).toBe(false)
        expect(text).not.toContain(body)
        expect(text).not.toMatch(/[{}]|\d{3}/)
      })
    }
    it('shows a plain sentence when the network fails', async () => {
      vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
      vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
      const err = await callAI({ mode: 'create', message: 'hi' }, 't').catch((e: unknown) => e)
      expect(friendlyErrorText(err)).not.toMatch(/fetch|TypeError/)
    })
  })

  it('offers a Try again button that can be disabled while offline', () => {
    const on = renderToStaticMarkup(createElement(TryAgainButton, { onRetry: () => {} }))
    expect(on).toContain('Try again')
    expect(on).not.toContain('disabled')
    expect(renderToStaticMarkup(createElement(TryAgainButton, { onRetry: () => {}, disabled: true }))).toContain('disabled')
  })
})

describe('after a shop is created or added', () => {
  it('tells the user to open SHOP', () => {
    expect(SHOP_NOTICE).toMatch(/SHOP/)
    expect(SHOP_NOTICE).toMatch(/WhatsApp number/)
    expect(SHOP_NOTICE).toMatch(/prices/)
    expect(SHOP_NOTICE).toMatch(/before you publish/)
    expect(createdMessage(example)).toContain(SHOP_NOTICE)
    const noShop = { ...example }
    delete noShop.storefront
    expect(createdMessage(noShop)).toBe('Created your stack.')
  })
  it('does the same when an edit adds a shop to a stack without one', () => {
    const noShop = { ...example }
    delete noShop.storefront
    const add = PATCH_DOCS.find((d) => d.type === 'setStorefront')!.example as unknown as PatchWithInverse
    expect(editedMessage([add], noShop)).toContain(SHOP_NOTICE)
    expect(editedMessage([add], example)).not.toContain(SHOP_NOTICE)
    expect(editedMessage([], noShop)).toBe('Applied 0 patches.')
  })
})

describe('phone numbers', () => {
  it('finds a number the user typed, in any common format', () => {
    expect(numberAppearsIn('919876543210', 'call me on 98765 43210')).toBe(true)
    expect(numberAppearsIn('919876543210', 'my whatsapp is +91 98765-43210')).toBe(true)
    expect(numberAppearsIn('9876543210', 'whatsapp 919876543210')).toBe(true)
    expect(numberAppearsIn('919876543210', 'a cafe with 12 and 34 items')).toBe(false)
    expect(numberAppearsIn('1234567890', 'I sell 5 teas for 120')).toBe(false)
  })
  it('keeps a typed number or the stack\'s own, and drops anything else', () => {
    expect(keepWhatsapp('919876543210', 'cafe, whatsapp 9876543210', undefined)).toBe('919876543210')
    expect(keepWhatsapp('1234567890', 'a cafe', undefined)).toBe('')
    expect(keepWhatsapp('1234567890', 'a cafe', '919000000001')).toBe('919000000001')
    expect(keepWhatsapp('+91 90000 00001', 'rename it', '919000000001')).toBe('+91 90000 00001')
    expect(keepWhatsapp('', 'x', '919000000001')).toBe('919000000001')
  })
  it('blanks an invented number in a created stack', () => {
    const made = { ...withShop({ whatsapp: '9999999999' }, { currency: 'INR', whatsapp: '9999999999' }) }
    const out = sanitizeCreatedStack(made, 'a cafe that sells tea')
    expect(out.storefront!.whatsapp).toBe('')
    expect(out.settings!.whatsapp).toBeUndefined()
    expect(StackSchema.safeParse(out).success).toBe(true)
  })
  it('keeps the number when the user wrote it', () => {
    const made = withShop({ whatsapp: '919876543210' }, { currency: 'INR', whatsapp: '919876543210' })
    const out = sanitizeCreatedStack(made, 'a cafe, my whatsapp number is 98765 43210')
    expect(out.storefront!.whatsapp).toBe('919876543210')
    expect(out.settings!.whatsapp).toBe('919876543210')
  })
  it('keeps the stack\'s number in edits and removes an invented one', () => {
    const stack = withShop({ whatsapp: '919000000001' })
    const patch = (sf: unknown, prev: unknown) =>
      ({ type: 'setStorefront', storefront: sf, previous: prev, inverse: { type: 'setStorefront', storefront: prev, previous: sf } }) as unknown as PatchWithInverse
    const invented = { ...stack.storefront!, whatsapp: '919111111111', tagline: 'New' }
    const [out] = sanitizePatches([patch(invented, stack.storefront)], { message: 'change the tagline', stack })
    expect(out!.type === 'setStorefront' && out!.storefront?.whatsapp).toBe('919000000001')
    expect(out!.type === 'setStorefront' && out!.storefront?.tagline).toBe('New')
    expect(out!.inverse.type === 'setStorefront' && out!.inverse.previous?.whatsapp).toBe('919000000001')
    const [typed] = sanitizePatches([patch(invented, stack.storefront)], { message: 'my new number is 91 91111 11111', stack })
    expect(typed!.type === 'setStorefront' && typed!.storefront?.whatsapp).toBe('919111111111')
  })
  it('tells the model not to invent numbers', () => {
    for (const mode of ['create', 'edit'] as const) {
      const p = buildSystemPrompt(mode)
      expect(p).toMatch(/NEVER invent a phone number/)
      expect(p).toContain('Keep the number the current stack already has')
    }
    expect(example.storefront!.whatsapp).toBe('')
    expect(example.settings?.whatsapp).toBeUndefined()
    expect(JSON.stringify(EXAMPLE_STACK)).not.toMatch(/\d{9,}/)
  })
})

describe('currency', () => {
  it('is INR unless the user\'s words say otherwise', () => {
    expect(keepCurrency('USD', 'a cafe in Pune', undefined)).toBe('INR')
    expect(keepCurrency('EUR', 'a bakery', undefined)).toBe('INR')
    expect(keepCurrency('USD', 'prices in dollars', undefined)).toBe('USD')
    expect(keepCurrency('USD', 'a cafe, tea costs $3', undefined)).toBe('USD')
    expect(keepCurrency('GBP', 'we charge £4', undefined)).toBe('GBP')
    expect(keepCurrency('EUR', 'a shop in Berlin, currency EUR', undefined)).toBe('EUR')
    expect(keepCurrency('AED', 'prices in dirhams', undefined)).toBe('AED')
    expect(keepCurrency('INR', 'anything', undefined)).toBe('INR')
  })
  it('keeps a currency the stack already uses', () => {
    expect(keepCurrency('USD', 'add a product', 'USD')).toBe('USD')
    expect(keepCurrency('USD', 'add a product', 'EUR')).toBe('EUR')
  })
  it('fixes a created stack and fills a missing currency', () => {
    const made = withShop({ currency: 'USD' }, { currency: 'USD' })
    const out = sanitizeCreatedStack(made, 'a cafe that sells tea')
    expect(out.storefront!.currency).toBe('INR')
    expect(out.settings!.currency).toBe('INR')
    const bare = { ...example }
    delete bare.settings
    delete bare.storefront
    expect(sanitizeCreatedStack(bare, 'a tailor').settings!.currency).toBe('INR')
    expect(sanitizeCreatedStack(withShop({ currency: 'USD' }, { currency: 'USD' }), 'prices in USD').storefront!.currency).toBe('USD')
  })
  it('tells the model the default', () => {
    for (const mode of ['create', 'edit'] as const) {
      expect(buildSystemPrompt(mode)).toMatch(/currency is "INR".*unless the user's words say another currency/)
    }
  })
})

describe('applied to what the AI returns', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  it('fetchAndValidate removes an invented number and a surprise currency from a created stack', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    const made = withShop({ whatsapp: '9876543210', currency: 'USD' }, { currency: 'USD', whatsapp: '9876543210' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(made)))
    const out = (await fetchAndValidate({ mode: 'create', message: 'a cafe in Pune' }, 't')) as Stack
    expect(out.storefront!.whatsapp).toBe('')
    expect(out.settings!.whatsapp).toBeUndefined()
    expect(out.storefront!.currency).toBe('INR')
    expect(out.settings!.currency).toBe('INR')
  })
  it('also applies after the repair attempt', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    const made = withShop({ whatsapp: '9876543210' })
    const answers = [{ nope: true }, made]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(answers.shift())))
    const out = (await fetchAndValidate({ mode: 'create', message: 'a cafe' }, 't')) as Stack
    expect(out.storefront!.whatsapp).toBe('')
  })
})
