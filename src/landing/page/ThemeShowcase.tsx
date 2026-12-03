import { useMemo, useState } from 'react'
import type { Storefront } from '../../schema/stack'
import { StorefrontView } from '../../storefront/customerPage/StorefrontView'
import { ThemedRoot } from '../../storefront/customerPage/ThemedRoot'
import { CANONICAL_THEME_IDS, THEME_REGISTRY, type CanonicalThemeId } from '../../storefront/theme/themes'
import { SECTION_IDS } from './content'
import { buildDemoStorefront } from './themeShowcaseDemo'

const NO_PHOTO = { kind: 'local', resolve: () => undefined } as const
const NO_CART: never[] = []
const noop = () => {}

export interface ThemeShowcaseProps {
  /** Test override for the demo Storefront. Its `themeId` is replaced by the chosen Theme. */
  demo?: Storefront
}

/**
 * The Theme_Showcase. One demo Storefront drawn by the real Customer_Page_Components, view-only,
 * with a single-choice group of the five Themes. `ThemedRoot` sets the Theme's variables on its own
 * container only and loads a Theme's font files when that Theme is first drawn (REQ-5.6, 5.9).
 * Choosing a Theme only changes state, so it redraws at once and makes no network request (REQ-5.4).
 */
export default function ThemeShowcase({ demo }: ThemeShowcaseProps = {}) {
  const [themeId, setThemeId] = useState<CanonicalThemeId>('modern')
  const base = useMemo(() => demo ?? buildDemoStorefront(), [demo])
  const storefront = useMemo(() => ({ ...base, themeId }), [base, themeId])
  return (
    <section className="lp-section lp-showcase" aria-labelledby={SECTION_IDS.themes}>
      <h2 id={SECTION_IDS.themes} tabIndex={-1} className="lp-h2">
        A website your customers can order from
      </h2>
      <fieldset className="lp-showcase__choices">
        <legend className="lp-showcase__legend"><span className="lp-visually-hidden">Shop look</span></legend>
        {CANONICAL_THEME_IDS.map((id) => (
          <label key={id} className="lp-showcase__choice">
            <input
              type="radio"
              name="lp-theme"
              value={id}
              checked={themeId === id}
              onChange={() => setThemeId(id)}
            />
            <span>{THEME_REGISTRY[id].displayName}</span>
          </label>
        ))}
      </fieldset>
      {/* View-only: inert removes every control from touch, mouse, keyboard and assistive technology. */}
      <div className="lp-showcase__demo" inert data-testid="theme-showcase-demo">
        <ThemedRoot themeId={themeId}>
          <div className="ps-page">
            <StorefrontView storefront={storefront} cart={NO_CART} onCartChange={noop} photo={NO_PHOTO} embedded />
          </div>
        </ThemedRoot>
      </div>
    </section>
  )
}
