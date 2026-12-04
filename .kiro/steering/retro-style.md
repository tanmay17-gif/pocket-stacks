---
inclusion: fileMatch
fileMatchPattern: ["src/ui/**", "src/engine/components/**", "src/styles/**", "src/landing/**", "src/bills/**", "src/storefront/theme/themes.ts"]
---

# Retro style guide
## Scope
- This guide covers the Classic theme (`classic` in `src/storefront/theme/themes.ts`) and the builder's own identity: app shell, Home screen, SHOP editor, sheets, bottom bar and More menu.
- The landing page is the Landing_Stack (`src/landing/stack/`): 7 flippable Cards in the 1-bit look (black on white, 2px borders, hard offset shadow, Pixel_Font titles). It follows this guide. Its spec is `.kiro/specs/living-stack/`. The older full-colour Landing_Page rules (`.kiro/specs/landing-alerts-remix/`) no longer apply to it.
- Storefront layouts as shipped (`layout` in `src/storefront/theme/themes.ts`): `classic` = stack, `modern` = editorial, `cafe` = menu, `street` = poster, `dark` = filmstrip. Only `classic` uses the retro look; see `storefront-themes.md`.
- The DevelopImage cross-fade is 800 ms and animates opacity only. This replaces the old 900 ms Develop_Effect exception. The 150 to 250 ms Motion rule below still applies to card changes. Under `prefers-reduced-motion` nothing animates.
- The other storefront themes (Modern Clean, Warm Café, Bold Street, Dark Pro) are not bound by the retro palette. Their rules are in `storefront-themes.md`.
- Builder screens keep this style even when they preview another theme. The preview applies its theme variables to the preview container only.

The look evokes 1987 black-and-white personal computing. The engine underneath is modern. Evoke the era; never copy Apple assets.

## Visual rules
- Palette: pure black `#000` on white `#fff`. One gray dither pattern for fills and the desktop background. No other colors except a single accent for errors (still drawn as black with a pattern if possible).
- Borders: 2px solid black. Cards and dialogs get a hard 3px offset drop shadow (no blur).
- Rounded corners only on buttons (6px). Cards are square.
- Patterns: dotted and checkerboard fills made with CSS gradients or tiny SVG, never bitmaps copied from old systems.
- Fonts: an open pixel font (Silkscreen or Pixelify Sans, SIL OFL) for titles and buttons. A readable system font for long text and numbers. Never Chicago or Geneva.
- Icons: draw our own simple 1-bit icons. A pointing-hand cursor on desktop; an inverted (black) highlight on touch.

## Motion
- Card changes use a short wipe or dissolve (150 to 250 ms). Respect `prefers-reduced-motion`.
- Button press inverts colors briefly.

## Phone-first
- Portrait cards that fill the screen width.
- Tap targets at least 44px. Body text at least 16px.
- High contrast is free with black and white; keep it.
- Long-press (500 ms) on any component opens its edit sheet. Show a small hint on first use.

## Sound (stretch)
- Only original sounds we make. Off by default.
