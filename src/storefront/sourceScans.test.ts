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
