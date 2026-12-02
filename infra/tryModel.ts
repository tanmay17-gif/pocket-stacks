/**
 * Calls the real Gemini model with 5 sample business descriptions, using the same prompt, JSON mode and repair
 * attempt as the app, and reports which answers pass StackSchema. Reads GEMINI_API_KEY and GEMINI_MODEL_ID from
 * infra/.env. Prints only the business, the verdict and short validation errors. Never prints the key, and
 * never prints the model's raw output.
 *
 *   npm run try-model            (from infra/)   or   npm run ai:try   (from the repo root)
 *
 * Optional: TRY_MODEL_DELAY_MS (default 13000) pauses between calls to stay under free-tier per-minute limits.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildRepairInfo, summarizeIssues } from '../src/ai/repair.js'
import { StackSchema } from '../src/schema/stack.js'
import { GeminiRateLimitError, buildSystemPrompt, buildUserContent, invokeModel, isAiConfigured } from './handler.js'
import type { AIRequestBody } from './types.js'

const SAMPLES = [
  'A tailor shop that tracks customer orders, measurements, prices, advances and due dates',
  'A small cafe that sells coffee, tea and snacks online and takes orders on WhatsApp',
  'A home tuition teacher who tracks students, monthly fees paid and unpaid, and class timings',
  'A kirana grocery store that tracks stock, low-stock items and customers who owe money',
  'A salon that tracks appointments, services offered with prices, and daily earnings',
]

const delayMs = Number(process.env.TRY_MODEL_DELAY_MS) >= 0 && process.env.TRY_MODEL_DELAY_MS ? Number(process.env.TRY_MODEL_DELAY_MS) : 13_000
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type Check = { ok: true } | { ok: false; errors: string[]; output: unknown }

function check(text: string): Check {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['(top level): the answer is not valid JSON'], output: text.slice(0, 2000) }
  }
  const r = StackSchema.strip().safeParse(parsed)
  if (r.success) return { ok: true }
  return { ok: false, errors: summarizeIssues(r.error.issues), output: parsed }
}

/** Gemini answers 503 now and then when it is busy. Try again a few times before giving up. */
async function ask(body: AIRequestBody): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await invokeModel(buildSystemPrompt(body.mode), buildUserContent(body))
    } catch (e) {
      const busy = e instanceof Error && /\((500|503)\)/.test(e.message)
      if (!busy || attempt >= 3) throw e
      await sleep(5_000 * attempt)
    }
  }
}

async function main(): Promise<void> {
  const envFile = fileURLToPath(new URL('../.env', import.meta.url))
  const envFileAlt = fileURLToPath(new URL('./.env', import.meta.url))
  for (const f of [envFile, envFileAlt]) {
    if (existsSync(f)) {
      process.loadEnvFile(f)
      break
    }
  }
  if (!isAiConfigured()) {
    console.error('Set GEMINI_API_KEY and GEMINI_MODEL_ID in infra/.env first (see infra/.env.example).')
    process.exitCode = 1
    return
  }
  console.log(`Model: ${process.env.GEMINI_MODEL_ID}. Prompt: ${buildSystemPrompt('create').length} characters.\n`)

  const results: { name: string; verdict: string }[] = []
  for (const [i, message] of SAMPLES.entries()) {
    if (i > 0) await sleep(delayMs)
    let verdict: string
    try {
      const first = check(await ask({ mode: 'create', message }))
      if (first.ok) {
        verdict = 'PASS'
      } else {
        await sleep(delayMs)
        const repairBody: AIRequestBody = {
          mode: 'create',
          message,
          repair: buildRepairInfo(first.output, first.errors.map((e) => ({ path: [], message: e }))),
        }
        const second = check(await ask(repairBody))
        verdict = second.ok
          ? `PASS after repair (first try failed: ${first.errors.slice(0, 3).join(' | ')})`
          : `FAIL (${second.errors.slice(0, 5).join(' | ')})`
      }
    } catch (e) {
      verdict =
        e instanceof GeminiRateLimitError
          ? 'RATE LIMITED by Gemini. Wait a minute or raise TRY_MODEL_DELAY_MS.'
          : `ERROR (${e instanceof Error ? e.message : 'unknown'})`
    }
    results.push({ name: message, verdict })
    console.log(`${i + 1}. ${message}\n   ${verdict}\n`)
  }

  const passed = results.filter((r) => r.verdict.startsWith('PASS')).length
  const first = results.filter((r) => r.verdict === 'PASS').length
  console.log(`${passed}/${results.length} valid (${first} on the first try).`)
  if (passed < results.length) process.exitCode = 1
}

void main()
