/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { resolve } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function originOf(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/** Builds the Content Security Policy string. Unset API URLs add no origin (REQ-10.8). */
export function buildCsp(storefrontApiUrl: string | undefined, aiApiUrl: string | undefined): string {
  const connect = ["'self'", originOf(storefrontApiUrl), originOf(aiApiUrl)].filter((o): o is string => o !== null)
  const img = ["'self'", 'data:', 'blob:', originOf(storefrontApiUrl)].filter((o): o is string => o !== null)
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `connect-src ${[...new Set(connect)].join(' ')}`,
    `img-src ${[...new Set(img)].join(' ')}`,
    "font-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

/** Adds the CSP meta tag to the production index.html only. */
function cspPlugin(csp: string): Plugin {
  return {
    name: 'pocket-stacks-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ]
    },
  }
}


const DEV_AI_PATH = '/api/ai'
const DEV_AI_BODY_LIMIT = 200 * 1024
type AiModule = {
  handler: (event: unknown) => Promise<{ statusCode: number; headers: Record<string, string>; body: string }>
  AIRequestBodySchema: { safeParse: (v: unknown) => { success: boolean } }
}
/**
 * Local AI route for `npm run dev`. Serves POST /api/ai by running the real Lambda handler (infra/handler.ts)
 * inside the dev server, with GEMINI_API_KEY and GEMINI_MODEL_ID read from infra/.env. The key stays in this
 * Node process: it is never defined into client code and never logged. Applies the same daily cap as the Lambda,
 * counted in memory.
 */
function devAiPlugin(): Plugin {
  const counts = new Map<string, number>()
  return {
    name: 'pocket-stacks-dev-ai',
    apply: 'serve',
    configureServer(server) {
      if (process.env.VITEST) return
      const fileEnv = loadEnv('development', resolve(server.config.root, 'infra'), '')
      for (const k of ['GEMINI_API_KEY', 'GEMINI_MODEL_ID', 'GEMINI_FALLBACK_MODEL_ID', 'AI_DAILY_CAP']) {
        if (!process.env[k] && fileEnv[k]) process.env[k] = fileEnv[k]
      }
      if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_MODEL_ID) {
        server.config.logger.warn('AI chat is off: set GEMINI_API_KEY and GEMINI_MODEL_ID in infra/.env (see infra/.env.example).')
      }
      server.middlewares.use(DEV_AI_PATH, (req, res) => {
        const send = (status: number, body: string, headers: Record<string, string> = {}) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
          res.end(body)
        }
        if (req.method !== 'POST') return send(405, JSON.stringify({ error: 'method_not_allowed' }))
        const chunks: Buffer[] = []
        let size = 0
        let tooBig = false
        req.on('data', (c: Buffer) => {
          size += c.length
          if (size > DEV_AI_BODY_LIMIT) tooBig = true
          else chunks.push(c)
        })
        req.on('end', () => {
          void (async () => {
            if (tooBig) return send(413, JSON.stringify({ error: 'payload_too_large' }))
            try {
              const text = Buffer.concat(chunks).toString('utf8')
              const mod = (await server.ssrLoadModule('/infra/handler.ts')) as unknown as AiModule
              const configured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL_ID)
              let valid = false
              try {
                valid = mod.AIRequestBodySchema.safeParse(JSON.parse(text)).success
              } catch {
                valid = false
              }
              if (valid && configured) {
                const cap = Number(process.env.AI_DAILY_CAP) > 0 ? Number(process.env.AI_DAILY_CAP) : 1000
                const day = new Date().toISOString().slice(0, 10)
                const count = (counts.get(day) ?? 0) + 1
                counts.set(day, count)
                if (count > cap) return send(429, JSON.stringify({ error: 'ai_daily_cap' }))
              }
              const headers: Record<string, string | undefined> = {}
              for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(',') : v
              const result = await mod.handler({ httpMethod: 'POST', headers, body: text })
              send(result.statusCode, result.body, result.headers['Retry-After'] ? { 'Retry-After': result.headers['Retry-After'] } : {})
            } catch {
              send(500, JSON.stringify({ error: 'internal' }))
            }
          })()
        })
      })
    },
  }
}
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const csp = buildCsp(env.VITE_STOREFRONT_API_URL, env.VITE_API_URL)
  return {
  // The CSP allows `font-src 'self'` only, so small font files must never be inlined as data: URLs.
  build: { assetsInlineLimit: 0 },
  // Production builds force the local-dev flag off so the bundler drops the Local_Dev_API branch.
  define: {
    // In dev, point the AI client at the local AI route unless a URL is configured. Only the path, never the key.
    ...(mode === 'development' && !env.VITE_AI_API_URL && !env.VITE_API_URL
      ? { 'import.meta.env.VITE_AI_API_URL': JSON.stringify(DEV_AI_PATH) }
      : {}),
    'import.meta.env.VITE_LOCAL_DEV': JSON.stringify(
      mode === 'production' ? '' : (loadEnv(mode, process.cwd(), 'VITE_').VITE_LOCAL_DEV ?? ''),
    ),
  },
  plugins: [
    cspPlugin(csp),
    devAiPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Pocket Stacks',
        short_name: 'Stacks',
        description: 'Build your own small app by talking. Use it offline.',
        theme_color: '#000000',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,woff,woff2,wav}'] },
    }),
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
}
})
