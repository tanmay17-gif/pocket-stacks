import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AIRateLimitedError, callAI } from './client'
import { handler, invokeModel, isAiConfigured } from '../../infra/handler'

const KEY = 'test-key-123'
const createEvent = (token = 'device-1') => ({
  httpMethod: 'POST',
  headers: { 'x-device-token': token },
  body: JSON.stringify({ mode: 'create', message: 'a shop' }),
})

describe('Gemini REST call', () => {
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', KEY)
    vi.stubEnv('GEMINI_MODEL_ID', 'test-model')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('posts JSON-mode generateContent with the key in a header, not the URL', async () => {
    const f = vi.fn(async () =>
      Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"name":"x"}' }] } }] }),
    )
    vi.stubGlobal('fetch', f)
    const text = await invokeModel('sys', 'user')
    expect(text).toBe('{"name":"x"}')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent')
    expect(url).not.toContain(KEY)
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY)
    const body = JSON.parse(init.body as string)
    expect(body.generationConfig.responseMimeType).toBe('application/json')
    expect(body.systemInstruction.parts[0].text).toBe('sys')
    expect(body.contents[0].parts[0].text).toBe('user')
  })

  it('is not configured without the key or the model id', () => {
    expect(isAiConfigured({ GEMINI_API_KEY: 'k', GEMINI_MODEL_ID: 'm' })).toBe(true)
    expect(isAiConfigured({ GEMINI_API_KEY: 'k' })).toBe(false)
    expect(isAiConfigured({ GEMINI_MODEL_ID: 'm' })).toBe(false)
    expect(isAiConfigured({})).toBe(false)
  })

  it('returns 503 ai_not_configured and makes no call when the key is missing', async () => {
    vi.stubEnv('GEMINI_API_KEY', '')
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const res = await handler(createEvent('t-missing'))
    expect(res.statusCode).toBe(503)
    expect(JSON.parse(res.body)).toEqual({ error: 'ai_not_configured' })
    expect(f).not.toHaveBeenCalled()
  })

  it('maps a Gemini 429 to ai_rate_limited with Retry-After', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":{"message":"quota"}}', { status: 429 })))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const res = await handler(createEvent('t-429'))
    expect(res.statusCode).toBe(429)
    expect(JSON.parse(res.body).error).toBe('ai_rate_limited')
    expect(res.headers['Retry-After']).toBe('60')
  })

  it('returns 502 for other Gemini failures and for non-JSON output', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 400 })))
    expect((await handler(createEvent('t-500'))).statusCode).toBe(502)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] })),
    )
    expect((await handler(createEvent('t-nonjson'))).statusCode).toBe(502)
  })

  it('never logs the key, the prompt or the response text', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"name":"secret-shop"}' }] } }] })),
    )
    const res = await handler(createEvent('t-log'))
    expect(res.statusCode).toBe(200)
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).not.toContain(KEY)
    expect(logged).not.toContain('a shop')
    expect(logged).not.toContain('secret-shop')
  })
})

describe('client friendly message for the Gemini limit', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  it('maps ai_rate_limited to AIRateLimitedError, which is not auto-retried', async () => {
    vi.stubEnv('VITE_AI_API_URL', 'https://x.test')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'ai_rate_limited', retryAfter: 60 }), { status: 429 })),
    )
    const err = await callAI({ mode: 'create', message: 'hi' }, 't').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AIRateLimitedError)
    expect((err as Error).message).toMatch(/free usage limit/)
  })
})
