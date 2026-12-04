# Credits and licenses

| Asset | Source | License |
|---|---|---|
| Silkscreen font | Jason Kottke, via `@fontsource/silkscreen` | SIL Open Font License 1.1 |
| App icon (`public/icon.svg`) | Made for this project | MIT |
| Inter font | Rasmus Andersson, via `@fontsource/inter` | SIL Open Font License 1.1 |
| Lora font | Cyreal, via `@fontsource/lora` | SIL Open Font License 1.1 |
| Nunito font | Vernon Adams, via `@fontsource/nunito` | SIL Open Font License 1.1 |
| Archivo Black font | Omnibus-Type, via `@fontsource/archivo-black` | SIL Open Font License 1.1 |
| Space Grotesk font | Florian Karsten, via `@fontsource/space-grotesk` | SIL Open Font License 1.1 |
| Order alert sound (`public/sounds/order-chime.wav`) | Synthesised for this project: two sine notes (660 Hz and 880 Hz) with a decaying envelope. No third-party sample. | MIT |

Landing page fonts: body and headings use Inter (400, 600 and 700), served from the same `@fontsource/inter` package as the Modern Clean theme; the logo and small accents (24 px or less) use Silkscreen. Both are bundled and never loaded from a remote host.
Theme fonts by theme: Classic 1-bit uses Silkscreen; Modern Clean uses Inter; Warm Café uses Lora and Nunito; Bold Street uses Archivo Black and Inter; Dark Pro uses Space Grotesk and Inter. Fonts are bundled from `@fontsource` packages and never loaded from a remote host.

Inline SVG graphics in the source (the chart and QR renderers and the publish sheet glyph) are drawn in code for this project and ship under the project MIT licence; they are not separate asset files. The landing page uses no image, illustration or sound files beyond the rows above.

Gallery icons on the landing page are Unicode emoji and need no separate asset. The app contains no stock photos or hot-linked assets. Any further drawn art (icons, landing illustrations) is made for this project, licensed MIT, and gets its own row in the table above.

Card stack update: no new asset file was added. The Drawn_Pattern (`src/art/`), the card fan, the landing card stack and the photo develop effect (dithering in `src/storefront/customerPage/dither.ts`) are drawn or generated in code for this project and ship under the project MIT licence. The dither approach is a common public-domain technique for 1-bit-style photo rendering. The home deck and the card look take their inspiration from 1980s personal card software; no code, art or text from it is used. No new font was added: Silkscreen and Inter stay credited in the rows above.
