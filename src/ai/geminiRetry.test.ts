import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { GEMINI_MAX_ATTEMPTS, GEMINI_TOTAL_BUDGET_MS, geminiBackoffMs, handler, invokeModel } from '../../infra/handler'

const ok = () => Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] })
const modelOf = (call: unknown[]) => /models\/([^:]+):/.exec(call[0] as string)![1]!

/** A fake clock so waits cost nothing and the budget can be checked. */
function clock() {
  let t = 0
  const waits: number[] = []
  return {
    now: () => t,
    sleep: async (ms: number) => {
      waits.push(ms)
      t += ms
    },
    advance: (ms: number) => {
      t += ms
    },
    waits,
  }
}

describe('Gemini retries', () => {
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'k')
    vi.stubEnv('GEMINI_MODEL_ID', 'main-model')
    vi.stubEnv('GEMINI_FALLBACK_MODEL_ID', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('backs off 0.5 s, 1 s, 2 s', () => {
    expect([1, 2, 3].map(geminiBackoffMs)).toEqual([500, 1000, 2000])
    expect(GEMINI_MAX_ATTEMPTS).toBe(4)
  })

  it('retries 503 and 500, then succeeds', async () => {
    const answers = [new Response('', { status: 503 }), new Response('', { status: 500 }), ok()]
    const f = vi.fn(async () => answers.shift()!)
    vi.stubGlobal('fetch', f)
    const c = clock()
    expect(await invokeModel('s', 'u', c)).toBe('{"ok":true}')
    expect(f).toHaveBeenCalledTimes(3)
    expect(c.waits).toEqual([500, 1000])
  })

  it('gives up after 3 retries (4 calls) and throws without any response text', async () => {
    const f = vi.fn(async () => new Response('secret body', { status: 503 }))
    vi.stubGlobal('fetch', f)
    const c = clock()
    const err = await invokeModel('s', 'u', c).catch((e: unknown) => e)
    expect(f).toHaveBeenCalledTimes(4)
    expect(c.waits).toEqual([500, 1000, 2000])
    expect((err as Error).message).toBe('Gemini request failed (503)')
  })

  it('does not retry 429, 400 or 404', async () => {
    for (const status of [429, 400, 404]) {
      const f = vi.fn(async () => new Response('', { status }))
      vi.stubGlobal('fetch', f)
      await invokeModel('s', 'u', clock()).catch(() => undefined)
      expect(f, String(status)).toHaveBeenCalledTimes(1)
    }
  })

  it('uses the fallback model for the last attempt only', async () => {
    vi.stubEnv('GEMINI_FALLBACK_MODEL_ID', 'backup-model')
    const f = vi.fn(async () => new Response('', { status: 503 }))
    vi.stubGlobal('fetch', f)
    await invokeModel('s', 'u', clock()).catch(() => undefined)
    expect(f.mock.calls.map(modelOf)).toEqual(['main-model', 'main-model', 'main-model', 'backup-model'])
  })

  it('uses the fallback model when it answers, and works without one', async () => {
    vi.stubEnv('GEMINI_FALLBACK_MODEL_ID', 'backup-model')
    const answers = [503, 503, 503].map((s) => new Response('', { status: s }))
    const f = vi.fn(async () => answers.shift() ?? ok())
    vi.stubGlobal('fetch', f)
    expect(await invokeModel('s', 'u', clock())).toBe('{"ok":true}')
    expect(modelOf(f.mock.calls[3]!)).toBe('backup-model')
  })

  it('stays inside the time budget when attempts are slow', async () => {
    const c = clock()
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      expect(init.signal).toBeDefined()
      c.advance(10_000) // each call takes 10 s before failing
      return new Response('', { status: 503 })
    })
    vi.stubGlobal('fetch', f)
    const start = c.now()
    await invokeModel('s', 'u', c).catch(() => undefined)
    expect(c.now() - start).toBeLessThan(25_000)
    expect(c.now() - start).toBeLessThanOrEqual(GEMINI_TOTAL_BUDGET_MS + 10_000)
    expect(f.mock.calls.length).toBeLessThan(4) // the budget ended the retries early
  })

  it('answers 502 from the Lambda when every try fails, and 200 when a retry works, with no key in logs', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'super-secret-key')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const event = (token: string) => ({
      httpMethod: 'POST',
      headers: { 'x-device-token': token },
      body: JSON.stringify({ mode: 'create', message: 'hi' }),
    })
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
      const failing = handler(event('retry-a'))
      await vi.runAllTimersAsync()
      const res = await failing
      expect(res.statusCode).toBe(502)
      expect(res.body).toBe('{"error":"AI service unavailable"}')

      const answers = [new Response('', { status: 503 }), ok()]
      vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!))
      const working = handler(event('retry-b'))
      await vi.runAllTimersAsync()
      expect((await working).statusCode).toBe(200)
    } finally {
      vi.useRealTimers()
    }
    expect(JSON.stringify(log.mock.calls)).not.toContain('super-secret-key')
    log.mockRestore()
  })
})

describe('fallback model settings are wired everywhere', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
  it('is in .env.example and the dev server', () => {
    expect(read('../../infra/.env.example')).toMatch(/^GEMINI_FALLBACK_MODEL_ID=$/m)
    expect(read('../../vite.config.ts')).toContain("'GEMINI_FALLBACK_MODEL_ID'")
  })
})
