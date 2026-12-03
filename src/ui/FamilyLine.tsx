import { MAX_FORKED_FROM_DEPTH, type ForkedFrom } from '../schema/stack'

/** Most ancestors named after the direct source (Requirement 14.2). */
export const MAX_SHOWN_ANCESTORS = 3

/**
 * Pure. The Family_Line text, or undefined when there is no source (Requirements 14.1, 14.2).
 * Holds only names and versions from `forkedFrom`: no slug, token, link or contact detail (14.6).
 */
export function familyLineText(forkedFrom: ForkedFrom | undefined): string | undefined {
  if (forkedFrom === undefined) return undefined
  const chain: ForkedFrom[] = []
  for (let node: ForkedFrom | undefined = forkedFrom; node && chain.length < MAX_FORKED_FROM_DEPTH; node = node.from) {
    chain.push(node)
  }
  const [source, ...ancestors] = chain
  if (!source) return undefined
  let text = `Made from ${source.name} v${source.version}`
  if (ancestors.length > 0) {
    const shown = ancestors.slice(0, MAX_SHOWN_ANCESTORS).map((a) => `${a.name} v${a.version}`)
    const more = ancestors.length - shown.length
    text += `, from ${shown.join(', ')}`
    if (more > 0) text += ` and ${more} more`
  }
  return text
}

/**
 * Plain-text family line (Requirement 14.5). Names render as React text, never as HTML.
 * Shown on the Home screen and the Stack screen only; the Customer_Page and the Tracking_Page
 * do not use it (Requirement 14.8).
 */
export function FamilyLine({ forkedFrom }: { forkedFrom: ForkedFrom | undefined }) {
  const text = familyLineText(forkedFrom)
  if (text === undefined) return null
  return (
    <p className="font-body" data-testid="family-line" style={{ margin: '0 0 8px', fontSize: '1rem' }}>
      {text}
    </p>
  )
}
