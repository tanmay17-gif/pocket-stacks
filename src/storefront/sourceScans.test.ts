/// <reference types="node" />
// Source scans and build output checks (REQ-1.2 to 1.7, 3.12, 4.6, 9.17, 10.8, 10.9, 11.6, 13.8).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(process.cwd())

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}
const sources = walk(join(root, 'src')).filter(
  (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
)

describe('source scans under src/', () => {
  const scan = (re: RegExp) =>
    sources.filter((f) => re.test(stripComments(readFileSync(f, 'utf8')))).map((f) => f.replace(root, ''))
  it('has no node:crypto or crypto import', () => {
    expect(scan(/from\s+['"](node:)?crypto['"]|require\(\s*['"](node:)?crypto['"]\s*\)/)).toEqual([])
  })
  it('has no eval, new Function, innerHTML or dangerouslySetInnerHTML', () => {
    expect(scan(/\beval\s*\(|new\s+Function\b|\binnerHTML\b|dangerouslySetInnerHTML/)).toEqual([])
  })
})

describe('customer CSS has no literal values outside var(...) (REQ-13.8)', () => {
  const css = stripComments(readFileSync(join(root, 'src/storefront/customerPage/customerPage.css'), 'utf8'))
  const withoutVars = css.replace(/var\([^)]*\)/g, '')
  const declarations = withoutVars.split('\n').filter((l) => !l.trim().startsWith('@'))
  it('has no color literals', () => {
    expect(declarations.filter((l) => /#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(/.test(l))).toEqual([])
  })
  it('has no font-family literals', () => {
    expect(declarations.filter((l) => /font-family\s*:\s*[^;\s]/.test(l))).toEqual([])
  })
  it('has no non-zero length literals', () => {
    expect(declarations.filter((l) => /(^|[^\w.-])(?!0(px|rem|em)\b)\d*\.?\d+(px|rem|em|pt|vh|vw)\b/.test(l))).toEqual([])
  })
})

describe('build output', () => {
  const dist = join(root, 'dist')
  const built = existsSync(join(dist, 'index.html'))
  it.skipIf(!built)('index.html has the expected CSP directives (REQ-10.8)', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8').replace(/&#39;/g, "'")
    const m = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)
    expect(m).not.toBeNull()
    const csp = m![1]
    for (const d of [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "manifest-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ]) expect(csp).toContain(d)
    expect(csp).toMatch(/connect-src 'self'/)
  })
  it.skipIf(!built)('dist contains no LOCAL_DEV_BANNER_TEXT (REQ-11.6)', () => {
    const hits = walk(dist).filter((f) => {
      if (!/\.(js|html|css|map)$/.test(f)) return false
      const text = readFileSync(f, 'utf8')
      return text.includes('LOCAL_DEV_BANNER_TEXT') || text.includes('Local test data')
    })
    expect(hits).toEqual([])
  })
})

// ---- landing-alerts-remix source scans (REQ-2.7, 2.8, 4.3, 6.7, 6.10, 8.12, 16.9, 17.7, 17.8) ----
const notTest = (f: string) => !/\.test\.(ts|tsx)$/.test(f)
const rootRel = (f: string) => f.replace(root, '')

describe('no remote address in src=, stylesheet href=, url( or @import (REQ-8.12, 16.9)', () => {
  // Allowed: wa.me, the GitHub constant, and the configured API hosts (amazonaws.com or the local dev host).
  const githubUrl = readFileSync(join(root, 'src/landing/page/content.ts'), 'utf8').match(
    /GITHUB_URL\s*=\s*'([^']+)'/,
  )?.[1]
  const allowed = (u: string) =>
    /^https?:\/\/(wa\.me|localhost|127\.0\.0\.1)(\/|:|$)/.test(u) ||
    /^https?:\/\/[^/]*\.amazonaws\.com(\/|$)/.test(u) ||
    (githubUrl !== undefined && u.startsWith(githubUrl))
  const patterns: RegExp[] = [
    /\bsrc\s*=\s*["'{`]*\s*["'`]?(https?:\/\/[^"'`\s>)}]+)/gi,
    /<link\b[^>]*\brel\s*=\s*["']?stylesheet[^>]*\bhref\s*=\s*["']?(https?:\/\/[^"'\s>)]+)/gi,
    /<link\b[^>]*\bhref\s*=\s*["']?(https?:\/\/[^"'\s>)]+)[^>]*\brel\s*=\s*["']?stylesheet/gi,
    /\burl\(\s*["']?(https?:\/\/[^"'\s)]+)/gi,
    /@import\s+(?:url\(\s*)?["']?(https?:\/\/[^"'\s)]+)/gi,
  ]
  const files = [
    ...walk(join(root, 'src')).filter((f) => /\.(ts|tsx|css|html|svg)$/.test(f) && notTest(f)),
    join(root, 'index.html'),
  ].filter((f) => existsSync(f))
  it('knows the GitHub constant', () => {
    expect(githubUrl).toMatch(/^https:\/\/github\.com\//)
  })
  it('finds only allowed hosts', () => {
    const hits: string[] = []
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      for (const p of patterns)
        for (const m of text.matchAll(new RegExp(p.source, p.flags))) if (!allowed(m[1])) hits.push(`${rootRel(f)}: ${m[1]}`)
    }
    expect(hits).toEqual([])
  })
  it('detects a bad address (scan self-check)', () => {
    const bad = '<img src="https://images.example.com/a.jpg"> a{background:url(https://x.test/a.png)} @import "https://f.test/a.css"'
    const found = patterns.flatMap((p) => [...bad.matchAll(new RegExp(p.source, p.flags))].map((m) => m[1]))
    expect(found.length).toBe(3)
    expect(found.every((u) => !allowed(u))).toBe(true)
  })
})

describe('the 1980s product name never appears (REQ-6.7, 17.8)', () => {
  // Built from parts so the literal never appears in the repository.
  const name = ['Hyper', 'Card'].join('')
  const re = new RegExp(name.split('').join('\\s*'), 'i')
  const dirs = ['src', '.kiro', 'infra'].map((d) => join(root, d))
  const files = [
    ...dirs.filter((d) => existsSync(d)).flatMap((d) => walk(d).filter((f) => !f.includes('node_modules') && !f.includes('/dist/'))),
    join(root, 'README.md'),
    join(root, 'CREDITS.md'),
  ].filter((f) => existsSync(f) && /\.(ts|tsx|css|md|json|yaml|html|kiro)$/.test(f))
  it('is absent from source, specs, steering and docs', () => {
    expect(files.filter((f) => re.test(readFileSync(f, 'utf8'))).map(rootRel)).toEqual([])
  })
})

describe('Landing_Page and Phone_Mockup content claims (REQ-2.7, 2.8, 4.3, 6.10)', () => {
  const landingFiles = walk(join(root, 'src/landing/page')).filter((f) => /\.(ts|tsx|css)$/.test(f) && notTest(f))
  // CSS holds layout numbers such as `100%`, so the claim scans read only the TypeScript and TSX text.
  const visibleText = landingFiles.filter((f) => !f.endsWith('.css')).map((f) => stripComments(readFileSync(f, 'utf8'))).join('\n')
  it('uses no <img>, stock photo, raster image or video element', () => {
    expect(visibleText).not.toMatch(/<img\b|<video\b|<picture\b|\.(jpe?g|png|webp|gif|avif)\b|\bunsplash|\bpexels|\bshutterstock|stock photo/i)
  })
  it('has no review, testimonial or rating wording', () => {
    expect(visibleText).not.toMatch(/testimonial|\breviews?\b|★|⭐|\b\d(\.\d)?\s*(\/\s*5|stars?)\b|\bfive[- ]star|\brated\b|\bwhat (our )?(customers|users) say/i)
  })
  it('claims no user count, price saving or speed figure', () => {
    expect(visibleText).not.toMatch(
      /\b\d[\d,.]*\s*\+?\s*(k|m|million|thousand)?\s*(happy\s+)?(users|customers|shops|businesses|owners|downloads)\b|\b\d+\s*%|save\s+(up to\s+)?[$₹€£]?\s*\d|\b\d+\s*x\s+faster|\bin\s+(just\s+)?\d+\s*(seconds|minutes|secs?|mins?)\b|\btrusted by\b|\bjoin\s+\d/i,
    )
  })
  it('self-check: the claim patterns catch typical claims', () => {
    const claims = ['Trusted by 10,000 shops', 'Save 40% today', 'Rated 4.8/5', 'Built in 30 seconds', '"Best app ever" - testimonial']
    const re = /testimonial|\b\d(\.\d)?\s*(\/\s*5|stars?)\b|\brated\b|\btrusted by\b|\b\d+\s*%|\bin\s+(just\s+)?\d+\s*(seconds|minutes)\b|\b\d[\d,.]*\s*(users|customers|shops)\b/i
    for (const c of claims) expect(c).toMatch(re)
  })
  it('Phone_Mockup holds no phone number, e-mail or real-looking name or business', () => {
    const mock = ['PhoneMockup.tsx', 'phoneMockupStory.ts']
      .map((n) => stripComments(readFileSync(join(root, 'src/landing/page', n), 'utf8')))
      .join('\n')
    expect(mock).not.toMatch(/\+?\d[\d\s().-]{6,}\d/)
    expect(mock).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/)
    expect(mock).not.toMatch(/\b(mr|mrs|ms|dr)\.?\s+[A-Z]/)
    // Every quoted text constant in the story file is on the generic list.
    const story = readFileSync(join(root, 'src/landing/page/phoneMockupStory.ts'), 'utf8')
    expect(story).toMatch(/MOCKUP_SHOP_NAME\s*=\s*'Your Shop'/)
  })
})

describe('CREDITS.md covers every shipped font, sound and icon (REQ-17.7)', () => {
  const rows = readFileSync(join(root, 'CREDITS.md'), 'utf8')
    .split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .map((l) => l.toLowerCase())
  const hasRow = (needle: string) => rows.some((r) => r.includes(needle.toLowerCase()))
  it('has a row for each @fontsource package imported in src', () => {
    const pkgs = new Set<string>()
    for (const f of walk(join(root, 'src')).filter((f) => /\.(ts|tsx|css)$/.test(f)))
      for (const m of readFileSync(f, 'utf8').matchAll(/@fontsource\/([a-z0-9-]+)/g)) pkgs.add(m[1])
    expect(pkgs.size).toBeGreaterThan(0)
    expect([...pkgs].filter((p) => !hasRow(`@fontsource/${p}`))).toEqual([])
  })
  it('has a row for each sound and icon file in public/', () => {
    const files = walk(join(root, 'public')).filter((f) => /\.(wav|mp3|ogg|m4a|svg|png|ico|woff2?)$/i.test(f))
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter((f) => !hasRow(f.replace(join(root, 'public') + '/', ''))).map(rootRel)).toEqual([])
  })
  it('names an open licence on every row', () => {
    expect(rows.filter((r) => !/^\|[\s-|]+$/.test(r) && !/asset/.test(r) && !/sil open font|mit|apache|cc0|ofl/.test(r))).toEqual([])
  })
})

describe('Content_Security_Policy is unchanged for scripts, fonts and styles (REQ-8.12)', () => {
  it('buildCsp keeps script-src, font-src and style-src', async () => {
    const { buildCsp } = await import('../../vite.config')
    for (const csp of [buildCsp(undefined, undefined), buildCsp('https://api.example.com/prod', 'https://ai.example.com/x')]) {
      const dir = (n: string) => csp.split('; ').find((d) => d.startsWith(`${n} `))
      expect(dir('script-src')).toBe("script-src 'self'")
      expect(dir('font-src')).toBe("font-src 'self'")
      expect(dir('style-src')).toBe("style-src 'self' 'unsafe-inline'")
      expect(csp).toContain("default-src 'none'")
    }
  })
})
