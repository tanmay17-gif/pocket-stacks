import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StatusTimeline, TIMELINE_STEPS } from './TrackingPage'

const css = readFileSync(new URL('./tracking.css', import.meta.url), 'utf8')
const html = (status: Parameters<typeof StatusTimeline>[0]['status']) => renderToStaticMarkup(createElement(StatusTimeline, { status }))

describe('tracking progress line', () => {
  it('keeps an ordered list with one row per step and aria-current on the current one', () => {
    const out = html('ready')
    expect(out).toContain('<ol')
    expect(out.match(/<li /g)).toHaveLength(TIMELINE_STEPS.length)
    expect(out.match(/aria-current="step"/g)).toHaveLength(1)
    expect(out).toMatch(/Ready<\/span><span class="ps-timeline__state">Current/)
  })
  it('shows Done with a drawn check for earlier steps only', () => {
    const out = html('ready')
    expect(out.match(/>Done</g)).toHaveLength(2)
    expect(out.match(/<polyline/g)).toHaveLength(2)
    expect(html('new')).not.toContain('<polyline')
  })
  it('keeps the cancelled message', () => {
    expect(html('cancelled')).toContain('This order was cancelled.')
  })
  it('uses a fixed 28px marker and theme variables for every colour', () => {
    expect(css).toMatch(/--ps-track-marker:\s*28px/)
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(rgb|hsl)a?\(/)
    expect(css).toMatch(/\.ps-timeline \.ps-timeline__step\s*\{/)
  })
  it('makes both buttons full width on phones', () => {
    expect(css).toMatch(/@media \(max-width: 600px\)[\s\S]*width:\s*100%/)
  })
})
