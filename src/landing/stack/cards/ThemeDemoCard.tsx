import { useMemo, useState } from 'react'
import './cards.css'
import type { Storefront } from '../../../schema/stack'
import { StorefrontView } from '../../../storefront/customerPage/StorefrontView'
import { ThemedRoot } from '../../../storefront/customerPage/ThemedRoot'
import {
  CANONICAL_THEME_IDS,
  THEME_REGISTRY,
  type CanonicalThemeId,
} from '../../../storefront/theme/themes'
import { buildDemoStorefront } from '../../page/themeShowcaseDemo'

const NO_PHOTO = { kind: 'local', resolve: () => undefined } as const
const NO_CART: never[] = []
const noop = () => {}

export const THEME_DEMO_HEADING = 'Pick a look'

export interface ThemeDemoCardProps {
  /** Id of the heading. The Landing_Stack moves focus to it after a Flip. */
  headingId?: string
  /** Test override for the demo Storefront. Its `themeId` is replaced by the chosen Theme. */
  demo?: Storefront
}

/**
 * Card 3. The Demo_Shop drawn by the real StorefrontView, view-only, in each of the five Themes.
 * `ThemedRoot` sets the Theme variables on the demo container only. Choosing a Theme only changes
 * state, so the redraw is immediate and makes no network request (REQ-2.5, 2.6).
 */
export function ThemeDemoCard({ headingId = 'ls-theme-heading', demo }: ThemeDemoCardProps = {}) {
  const [themeId, setThemeId] = useState<CanonicalThemeId>('modern')
  const base = useMemo(() => demo ?? buildDemoStorefront(), [demo])
  const storefront = useMemo(() => ({ ...base, themeId }), [base, themeId])
  return (
    <div className="ls-card-body ls-theme-demo ls-card__text">
      <h2 id={headingId} tabIndex={-1} className="ls-card-heading">
        {THEME_DEMO_HEADING}
      </h2>
      <fieldset className="ls-theme-demo__choices ls-theme-demo__row">
        <legend className="ls-visually-hidden">Shop look</legend>
        {CANONICAL_THEME_IDS.map((id) => (
          <label key={id} className="ls-theme-demo__choice">
            <input
              type="radio"
              name="ls-theme"
              value={id}
              checked={themeId === id}
              onChange={() => setThemeId(id)}
            />
            <span>{THEME_REGISTRY[id].displayName}</span>
          </label>
        ))}
      </fieldset>
      {/* View-only: inert removes every control from touch, mouse, keyboard and assistive technology. */}
      <div className="ls-theme-demo__demo" inert data-testid="theme-demo-card">
        <ThemedRoot themeId={themeId}>
          <div className="ps-page">
            <StorefrontView
              storefront={storefront}
              cart={NO_CART}
              onCartChange={noop}
              photo={NO_PHOTO}
              embedded
            />
          </div>
        </ThemedRoot>
      </div>
    </div>
  )
}

export default ThemeDemoCard
