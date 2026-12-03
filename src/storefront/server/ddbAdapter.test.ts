/**
 * DdbAdapter image methods against a mocked DocumentClient, plus the Lambda image routes and a
 * text inspection of infra/template.yaml (IAM, CORS, routes).
 * Requirements: 12.18, 14.9-14.14.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { DdbAdapter } from '../../../infra/server/ddbAdapter'
import {
  ROUTE_TEMPLATES,
  binaryResult,
  createHandler,
  matchRoute,
  rawBytesOf,
  type HttpApiEvent,
} from '../../../infra/storefrontHandler'
import { createStorefrontService } from './service'
import { MemoryAdapter } from './memoryAdapter'
import { runImageAdapterContract } from './imageAdapterContract'

type Row = Record<string, unknown>
// The AWS SDK is installed under infra/ only, so commands are recognised by name and shape.
interface Cmd {
  constructor: { name: string }
  input: Record<string, unknown> & { Item?: Row; Key?: Row; ExpressionAttributeValues?: Row }
}
type DynamoDBDocumentClient = ConstructorParameters<typeof DdbAdapter>[1] & object
type PutCommand = Cmd

/** In-memory stand-in for the DynamoDB document client: Put, Get, Delete and Query by pk/begins_with(sk). */
function fakeClient(): { client: DynamoDBDocumentClient; rows: Map<string, Row> } {
  const rows = new Map<string, Row>()
  const key = (pk: unknown, sk: unknown) => `${String(pk)}|${String(sk)}`
  const copy = (r: Row): Row => {
    const out: Row = {}
    for (const [k, v] of Object.entries(r)) out[k] = v instanceof Uint8Array ? v.slice() : v
    return out
  }
  const send = async (c: unknown): Promise<unknown> => {
    const cmd = c as Cmd
    const name = cmd.constructor.name
    if (name === 'PutCommand') {
      const item = cmd.input.Item!
      rows.set(key(item.pk, item.sk), copy(item))
      return {}
    }
    if (name === 'GetCommand') {
      const k = cmd.input.Key!
      const r = rows.get(key(k.pk, k.sk))
      return r ? { Item: copy(r) } : {}
    }
    if (name === 'DeleteCommand') {
      const k = cmd.input.Key!
      rows.delete(key(k.pk, k.sk))
      return {}
    }
    if (name === 'QueryCommand') {
      const v = cmd.input.ExpressionAttributeValues!
      const hits = [...rows.values()].filter(
        (r) => r.pk === v[':pk'] && String(r.sk).startsWith(String(v[':prefix'])),
      )
      if (cmd.input.Select === 'COUNT') return { Count: hits.length }
      return { Items: hits.map((r) => ({ pk: r.pk, sk: r.sk })), Count: hits.length }
    }
    throw new Error('unexpected command')
  }
  return { client: { send } as unknown as DynamoDBDocumentClient, rows }
}

runImageAdapterContract('DdbAdapter (mocked client)', () => new DdbAdapter('T', fakeClient().client))
runImageAdapterContract('MemoryAdapter', () => new MemoryAdapter())

describe('DdbAdapter image keys', () => {
  it('stores the image under sk IMAGE#<id> in the same table with a Binary attribute', async () => {
    const send = vi.fn(async (_c: unknown) => ({}))
    const a = new DdbAdapter('Table1', { send } as unknown as DynamoDBDocumentClient)
    await a.putImageItem('shop-a-abc123', 'A'.repeat(22), {
      bytes: Uint8Array.of(1, 2),
      mimeType: 'image/jpeg',
      byteSize: 2,
      createdAt: 'x',
    })
    const cmd = send.mock.calls[0]![0] as PutCommand
    expect(cmd.input.TableName).toBe('Table1')
    expect(cmd.input.Item).toMatchObject({ pk: 'SHOP#shop-a-abc123', sk: `IMAGE#${'A'.repeat(22)}` })
    expect(cmd.input.Item!.bytes).toBeInstanceOf(Uint8Array)
  })
})

describe('binary encoding', () => {
  it('decodes base64 request bodies byte for byte', () => {
    const raw = Uint8Array.from({ length: 256 }, (_, i) => i)
    const body = Buffer.from(raw).toString('base64')
    expect(Array.from(rawBytesOf({ body, isBase64Encoded: true }))).toEqual(Array.from(raw))
    expect(rawBytesOf({ body: null }).byteLength).toBe(0)
  })

  it('base64-encodes a 200 photo with isBase64Encoded and no JSON content type', () => {
    const raw = Uint8Array.from({ length: 256 }, (_, i) => i)
    const r = binaryResult({ ALLOWED_ORIGIN: 'https://a.example' }, 200, { ETag: '"x"' }, raw)
    expect(r.isBase64Encoded).toBe(true)
    expect(Array.from(Buffer.from(r.body, 'base64'))).toEqual(Array.from(raw))
    expect(r.headers['Content-Type']).toBeUndefined()
    expect(r.headers.ETag).toBe('"x"')
  })

  it('sends an empty, non-encoded body for 304 and 404', () => {
    for (const s of [304, 404]) {
      const r = binaryResult({}, s, { 'Cache-Control': 'no-store' }, undefined)
      expect(r.body).toBe('')
      expect(r.isBase64Encoded).toBeUndefined()
    }
  })
})

describe('route table', () => {
  const id = 'A'.repeat(22)
  it('matches the three image routes with decoded params', () => {
    for (const m of ['PUT', 'DELETE', 'GET']) {
      const r = matchRoute(m, `/storefronts/shop-a-abc123/images/${id}`)
      expect(r?.routed.route).toBe(`${m} /storefronts/:slug/images/:imageId`)
      expect(r?.params).toEqual(['shop-a-abc123', id])
    }
  })
  it('does not match other methods on an image path', () => {
    expect(matchRoute('POST', `/storefronts/s/images/${id}`)).toBeUndefined()
    expect(matchRoute('PATCH', `/storefronts/s/images/${id}`)).toBeUndefined()
  })
  it('lists every template once', () => {
    expect(new Set(ROUTE_TEMPLATES).size).toBe(ROUTE_TEMPLATES.length)
    expect(ROUTE_TEMPLATES).toContain('GET /storefronts/:slug/images/:imageId')
  })
})

describe('Lambda image routes', () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4)
  const imageId = 'Z'.repeat(22)

  async function setup() {
    const adapter = new MemoryAdapter()
    const service = createStorefrontService(adapter)
    const handle = createHandler({
      service,
      images: { adapter },
      aiQuota: { incrementAiQuota: async () => 1 },
      ai: async () => ({ statusCode: 200, headers: {}, body: '' }),
      env: { ALLOWED_ORIGIN: 'https://a.example' },
      now: () => new Date('2025-01-01T00:00:00Z'),
    })
    return { adapter, handle }
  }
  const ev = (method: string, path: string, extra: Partial<HttpApiEvent> = {}): HttpApiEvent => ({
    rawPath: path,
    requestContext: { http: { method, sourceIp: '1.2.3.4' } },
    ...extra,
  })

  it('answers 404 for a missing photo and logs only template and status', async () => {
    const { handle } = await setup()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const r = await handle(ev('GET', `/storefronts/shop-a-abc123/images/${imageId}`))
    expect(r.statusCode).toBe(404)
    expect(r.headers['Cache-Control']).toBe('no-store')
    const line = JSON.parse(String(log.mock.calls[0]![0]))
    expect(Object.keys(line).sort()).toEqual(['route', 'statusCode'])
    expect(line.route).toBe('GET /storefronts/:slug/images/:imageId')
    log.mockRestore()
  })

  it('rejects an unauthenticated PUT with 401 and does not log the slug', async () => {
    const { handle } = await setup()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const r = await handle(
      ev('PUT', `/storefronts/shop-a-abc123/images/${imageId}`, {
        body: Buffer.from(jpeg).toString('base64'),
        isBase64Encoded: true,
        headers: { 'content-type': 'image/jpeg' },
      }),
    )
    expect(r.statusCode).toBe(401)
    expect(String(log.mock.calls[0]![0])).not.toContain('shop-a-abc123')
    log.mockRestore()
  })

  it('answers 413 for an oversized base64 body before the service runs', async () => {
    const { handle } = await setup()
    const big = Buffer.alloc(41 * 1024, 1).toString('base64')
    const r = await handle(
      ev('PUT', `/storefronts/shop-a-abc123/images/${imageId}`, {
        body: big,
        isBase64Encoded: true,
        headers: { 'content-type': 'image/jpeg' },
      }),
    )
    expect(r.statusCode).toBe(413)
  })
})

describe('template.yaml inspection', () => {
  const t = readFileSync(new URL('../../../infra/template.yaml', import.meta.url), 'utf8')

  it('adds only dynamodb:DeleteItem to the existing actions, scoped to the table', () => {
    const block = /Action:\n((?:\s+- dynamodb:\w+\n)+)\s+Resource: (.+)/.exec(t)
    expect(block).not.toBeNull()
    const actions = [...block![1]!.matchAll(/dynamodb:(\w+)/g)].map((m) => m[1])
    expect(actions.sort()).toEqual(['DeleteItem', 'GetItem', 'PutItem', 'Query', 'UpdateItem'])
    expect(block![2]!.trim()).toBe('!GetAtt OrderStoreTable.Arn')
    expect(t).not.toMatch(/dynamodb:\*|Resource: ['"]?\*/)
  })

  it('keeps CORS: one origin param, DELETE and PUT allowed, owner token header', () => {
    expect(t).toContain('- !Ref AppOrigin')
    expect(t).not.toMatch(/AllowOrigins:\s*\n\s+- ['"]?\*/)
    for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(t).toContain(`- ${m}\n`)
    expect(t).toContain('- X-Owner-Token')
    expect(t).toContain('- Content-Type')
  })

  it('keeps the single proxy route and the Gemini settings', () => {
    expect(t).toContain('Path: /{proxy+}')
    expect(t).toContain('Method: ANY')
    expect((t.match(/Type: HttpApi\b/g) ?? []).length).toBe(1)
    expect(t).toContain('GEMINI_API_KEY: !Ref GeminiApiKey')
    expect(t).toContain('GEMINI_MODEL_ID: !Ref GeminiModelId')
    expect(t).toContain('GEMINI_FALLBACK_MODEL_ID: !Ref GeminiFallbackModelId')
  })
})
