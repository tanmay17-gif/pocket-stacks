---
inclusion: fileMatch
fileMatchPattern: ["src/storefront/theme/**", "src/storefront/customerPage/**", "src/ui/ShopEditor.tsx", "src/ai/**"]
---
# Storefront themes
The public customer page and tracking page use one of five themes. The builder keeps the Classic style (`retro-style.md`). Only Classic is bound by the retro palette.
## The five themes
| Id | Name | Layout | Header | Notes |
|---|---|---|---|---|
| `classic` | Classic 1-bit | grid | centered | Black on white, 2px borders, square cards, hard offset shadow, Silkscreen headings |
| `modern` | Modern Clean | grid | banner | Inter, teal primary. The fallback theme |
| `cafe` | Warm Café | list | centered | Lora headings, Nunito body, warm browns |
| `street` | Bold Street | grid | split | Archivo Black headings, hard shadow, red primary |
| `dark` | Dark Pro | list | banner | Dark surfaces, Space Grotesk headings, teal primary |
- Layout is `grid` or `list`. Header style is `centered`, `banner` or `split`. Grid shows at least two cards per row at 360 px. List shows one product per row with photo or emoji beside the text.
- Every theme has its own primary colour. Content (text, products, prices, controls) is identical across themes. Only style differs.
## CSS variable contract
- `src/storefront/theme/themes.ts` is the only file with literal style values for the customer page. Components use `var(--ps-...)` only.
- Every theme defines the same names (`THEME_VAR_NAMES`): colours (`--ps-color-bg`, `surface`, `text`, `text-muted`, `primary`, `on-primary`, `border`, `danger`, `success`, `disabled`), fonts (`--ps-font-body`, `--ps-font-heading`), font sizes (`--ps-font-size-sm|md|lg|xl`), spacing (`--ps-space-1|2|3|4|6`), radii (`--ps-radius-sm|md|lg|pill`), shadows (`--ps-shadow-card`, `--ps-shadow-bar`), sizes (`--ps-tap-min`, `--ps-card-min`, `--ps-bar-height`, `--ps-border-width`) and durations (`--ps-dur-fast`, `--ps-dur-base`).
- Variables are set with `style.setProperty` on the page container (or the preview container only). The theme id is only a key into the registry, never part of a CSS string, class name, selector or URL.
- Fonts are self-hosted `@fontsource` Latin files with `font-display: swap`. A theme loads only its own fonts. Add a `CREDITS.md` row for every font.
## Shared use
- The landing page Theme_Showcase and the order-confirmation WhatsApp_Handoff use the same Theme_Registry and the same Customer_Page_Components as the public page. There is no second copy of the markup or styles. The showcase applies theme variables to its demo container only and is view-only.
## Accessibility rules
- WCAG AA contrast for every theme: body text on page and on card, muted text on card, and text on primary at least 4.5:1. Input borders and focus outline at least 3:1. Large text at least 3:1. An automated test checks every pair.
- Every button, stepper, link, cart bar and form field is at least 44 px high and wide. Body text is at least 16 px. Focus outline is visible everywhere. No horizontal scroll from 320 px.
- Status, unavailable products and errors use text as well as colour. Product photos have alt text equal to the product name.
## Motion
- Subtle only: card fade or rise on first show, button press, cart count change. Each at most 300 ms.
- Under `prefers-reduced-motion: reduce`, all animation and transition durations are zero and nothing moves. With zero durations, elements show their final state with no flash of the starting state.
## Legacy ids and fallback
- `default` maps to `modern`, `warm` to `cafe`, `dark` to `dark`. Stacks are migrated on load. Old published storefronts keep their stored id and the client resolves it.
- Any other string, including `__proto__` and `constructor`, resolves to the fallback theme `modern`. Use `Object.hasOwn` for lookups. Resolution is total.
## AI and picker
- The prompt lists the five canonical ids with a one-line use each. The AI output is sanitised to a canonical id. A theme change is a `setStorefront` patch that changes only `themeId`, with an exact inverse.
- The SHOP theme picker is a single-choice group with swatches and 44 px targets. The live preview renders the real customer page components and redraws in under 200 ms with no network call.
