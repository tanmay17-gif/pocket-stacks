import { CANONICAL_THEME_IDS, FALLBACK_THEME_ID, LEGACY_THEME_MAP, resolveCanonicalThemeId } from './themeIds'
import type { CanonicalThemeId } from './themeIds'
export { CANONICAL_THEME_IDS, FALLBACK_THEME_ID, LEGACY_THEME_MAP, resolveCanonicalThemeId }
export type { CanonicalThemeId }
// The only file with literal style values for the Customer_Page (REQ-13.8).
// `themeId` comes from untrusted storefront data. It is only a key into the
// static THEME_REGISTRY and never goes into a CSS string, class name or URL.

export const THEME_VAR_NAMES = [
  '--ps-color-bg',
  '--ps-color-surface',
  '--ps-color-text',
  '--ps-color-text-muted',
  '--ps-color-primary',
  '--ps-color-on-primary',
  '--ps-color-border',
  '--ps-color-danger',
  '--ps-color-success',
  '--ps-color-disabled',
  '--ps-font-body',
  '--ps-font-heading',
  '--ps-font-size-sm',
  '--ps-font-size-md',
  '--ps-font-size-lg',
  '--ps-font-size-xl',
  '--ps-space-1',
  '--ps-space-2',
  '--ps-space-3',
  '--ps-space-4',
  '--ps-space-6',
  '--ps-radius-sm',
  '--ps-radius-md',
  '--ps-radius-lg',
  '--ps-radius-pill',
  '--ps-shadow-card',
  '--ps-shadow-bar',
  '--ps-tap-min',
  '--ps-card-min',
  '--ps-bar-height',
  '--ps-border-width',
  '--ps-dur-fast',
  '--ps-dur-base',
  '--ps-photo-w',
  '--ps-photo-h',
  '--ps-heading-weight',
  '--ps-page-max',
  '--ps-bleed',
  '--ps-photo-ratio',
  '--ps-hero-bg',
  '--ps-hero-text',
  '--ps-hero-accent',
  '--ps-hero-on-accent',
  '--ps-hero-title',
  '--ps-hero-pad',
  '--ps-hero-emoji',
  '--ps-hero-art-max',
  '--ps-hero-min',
  '--ps-hero-overlap',
  '--ps-hero-w',
  '--ps-hero-scene-h',
  '--ps-hero-bar',
  '--ps-hero-box',
  '--ps-hero-side',
  '--ps-hero-arch-max',
  '--ps-hero-card-max',
  '--ps-hero-poster-title',
  '--ps-hero-tracking',
  '--ps-cover-ratio',
  '--ps-index-photo',
  '--ps-index-num',
  '--ps-leader-min',
  '--ps-menu-photo',
  '--ps-poster-price',
  '--ps-poster-stub',
  '--ps-strip-card',
] as const

export type ThemeVarName = (typeof THEME_VAR_NAMES)[number]
export type ThemeVars = Record<ThemeVarName, string>

export type ThemeLayout = 'grid' | 'list' | 'stack' | 'editorial' | 'menu' | 'poster' | 'filmstrip'
export type HeaderStyle = 'centered' | 'banner' | 'split'


export type FontLoader = () => Promise<unknown>

export interface ThemeDefinition {
  id: CanonicalThemeId
  displayName: string
  layout: ThemeLayout
  headerStyle: HeaderStyle
  vars: ThemeVars
  /** Dynamic imports of this theme's own @fontsource Latin files; only the resolved theme's run (REQ-4.12). */
  fontFiles: readonly FontLoader[]
  /** Font family names this theme loads; each needs a CREDITS.md row. */
  fontFamilies: readonly string[]
}

const BASE_VARS: ThemeVars = {
  '--ps-color-bg': '#f7f7f5',
  '--ps-color-surface': '#ffffff',
  '--ps-color-text': '#1f2328',
  '--ps-color-text-muted': '#5b636b',
  '--ps-color-primary': '#0f766e',
  '--ps-color-on-primary': '#ffffff',
  '--ps-color-border': '#6f757c',
  '--ps-color-danger': '#b42318',
  '--ps-color-success': '#15803d',
  '--ps-color-disabled': '#9aa1a8',
  '--ps-font-body': '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  '--ps-font-heading': '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  '--ps-font-size-sm': '1rem',
  '--ps-font-size-md': '1rem',
  '--ps-font-size-lg': '1.25rem',
  '--ps-font-size-xl': '1.75rem',
  '--ps-space-1': '4px',
  '--ps-space-2': '8px',
  '--ps-space-3': '12px',
  '--ps-space-4': '16px',
  '--ps-space-6': '24px',
  '--ps-radius-sm': '6px',
  '--ps-radius-md': '12px',
  '--ps-radius-lg': '20px',
  '--ps-radius-pill': '999px',
  '--ps-shadow-card': '0 1px 3px rgba(0, 0, 0, 0.12)',
  '--ps-shadow-bar': '0 -2px 8px rgba(0, 0, 0, 0.15)',
  '--ps-tap-min': '44px',
  '--ps-card-min': '140px', // two columns fit at 360px: (360 - 2*16 + 12) / (140 + 12) >= 2
  '--ps-bar-height': '64px',
  '--ps-border-width': '1px',
  '--ps-dur-fast': '120ms',
  '--ps-dur-base': '240ms',
  '--ps-photo-w': '160px',
  '--ps-photo-h': '120px',
  '--ps-heading-weight': '700',
  '--ps-page-max': '1080px',
  '--ps-bleed': '100vmax',
  '--ps-photo-ratio': '4 / 3',
  '--ps-hero-bg': '#0b4f4a',
  '--ps-hero-text': '#ffffff',
  '--ps-hero-accent': '#ffffff',
  '--ps-hero-on-accent': '#0b4f4a',
  '--ps-hero-title': 'clamp(2.25rem, 8cqi, 4.5rem)',
  '--ps-hero-pad': 'clamp(40px, 8cqi, 88px)',
  '--ps-hero-emoji': 'clamp(2.5rem, 9cqi, 5rem)',
  '--ps-hero-art-max': '560px',
  '--ps-hero-min': '62svh',
  '--ps-hero-overlap': '48px',
  '--ps-hero-w': '100vw',
  '--ps-hero-scene-h': 'clamp(220px, 46svh, 520px)',
  '--ps-hero-bar': '24px',
  '--ps-hero-box': '14px',
  '--ps-hero-side': 'min(42%, 400px)',
  '--ps-hero-arch-max': '640px',
  '--ps-hero-card-max': '560px',
  '--ps-hero-poster-title': 'clamp(2.25rem, 15cqi, 6.5rem)',
  '--ps-hero-tracking': '0.04em',
  '--ps-cover-ratio': '16 / 9',
  '--ps-index-photo': '72px',
  '--ps-index-num': '2.5rem',
  '--ps-leader-min': '24px',
  '--ps-menu-photo': '64px',
  '--ps-poster-price': 'clamp(2rem, 11cqi, 3.5rem)',
  '--ps-poster-stub': '2px',
  '--ps-strip-card': 'min(82%, 300px)',
}

const CLASSIC_VARS: ThemeVars = {
  ...BASE_VARS,
  '--ps-heading-weight': '400',
  '--ps-hero-bg': '#000000',
  '--ps-hero-text': '#ffffff',
  '--ps-hero-accent': '#ffffff',
  '--ps-hero-on-accent': '#000000',
  '--ps-color-bg': '#ffffff',
  '--ps-color-surface': '#ffffff',
  '--ps-color-text': '#000000',
  '--ps-color-text-muted': '#444444',
  '--ps-color-primary': '#000000',
  '--ps-color-on-primary': '#ffffff',
  '--ps-color-border': '#000000',
  '--ps-font-body': 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  '--ps-font-heading': '"Silkscreen", monospace',
  '--ps-border-width': '2px',
  '--ps-dur-fast': '100ms',
  '--ps-dur-base': '200ms',
  '--ps-radius-sm': '0',
  '--ps-radius-md': '0',
  '--ps-radius-lg': '0',
  '--ps-radius-pill': '0',
  '--ps-shadow-card': '3px 3px 0 #000000',
  '--ps-shadow-bar': '0 -2px 0 #000000',
}

const CAFE_VARS: ThemeVars = {
  ...BASE_VARS,
  '--ps-photo-ratio': '1',
  '--ps-hero-bg': '#4a2c1a',
  '--ps-hero-text': '#fff8f0',
  '--ps-hero-accent': '#f4b183',
  '--ps-hero-on-accent': '#2b1a10',
  '--ps-color-bg': '#fff8f0',
  '--ps-color-text': '#3b2a1e',
  '--ps-color-text-muted': '#6b5444',
  '--ps-color-primary': '#c2410c',
  '--ps-color-border': '#8a6d55',
  '--ps-photo-w': '96px',
  '--ps-photo-h': '96px',
  '--ps-font-body': '"Nunito", system-ui, sans-serif',
  '--ps-font-heading': '"Lora", Georgia, serif',
  '--ps-radius-md': '16px',
  '--ps-radius-lg': '24px',
  '--ps-shadow-card': '0 2px 6px rgba(59, 42, 30, 0.18)',
}

const STREET_VARS: ThemeVars = {
  ...BASE_VARS,
  '--ps-heading-weight': '400',
  '--ps-hero-bg': '#b91c1c',
  '--ps-hero-text': '#ffffff',
  '--ps-hero-accent': '#ffd400',
  '--ps-hero-on-accent': '#111111',
  '--ps-color-bg': '#fff7d6',
  '--ps-color-text': '#111111',
  '--ps-color-primary': '#b91c1c',
  '--ps-color-on-primary': '#ffffff',
  '--ps-color-border': '#111111',
  '--ps-font-heading': '"Archivo Black", Impact, sans-serif',
  '--ps-border-width': '2px',
  '--ps-shadow-card': '4px 4px 0 #111111',
  '--ps-radius-sm': '4px',
  '--ps-radius-md': '8px',
  '--ps-radius-lg': '12px',
}

const DARK_VARS: ThemeVars = {
  ...BASE_VARS,
  '--ps-photo-ratio': '1',
  '--ps-hero-min': '72svh',
  '--ps-hero-bg': '#1f2329',
  '--ps-hero-text': '#eef0f2',
  '--ps-hero-accent': '#2dd4bf',
  '--ps-hero-on-accent': '#0b1514',
  '--ps-color-bg': '#14161a',
  '--ps-color-surface': '#1f2329',
  '--ps-color-text': '#eef0f2',
  '--ps-color-text-muted': '#a3abb3',
  '--ps-color-primary': '#2dd4bf',
  '--ps-color-on-primary': '#0b1514',
  '--ps-color-border': '#6b737b',
  '--ps-color-disabled': '#6b737b',
  '--ps-photo-w': '96px',
  '--ps-photo-h': '96px',
  '--ps-font-heading': '"Space Grotesk", system-ui, sans-serif',
  '--ps-shadow-card': '0 1px 4px rgba(0, 0, 0, 0.6)',
}

// Font files: Latin subset only, each import carries `font-display: swap` in its generated @font-face.
// Only the resolved theme's loaders run, so the other themes' fonts are not fetched (REQ-4.12).
export const THEME_REGISTRY: Readonly<Record<CanonicalThemeId, ThemeDefinition>> = {
  classic: {
    id: 'classic', displayName: 'Classic 1-bit', layout: 'stack', headerStyle: 'centered', vars: CLASSIC_VARS,
    fontFiles: [() => import('@fontsource/silkscreen/latin-400.css')],
    fontFamilies: ['Silkscreen'],
  },
  modern: {
    id: 'modern', displayName: 'Modern Clean', layout: 'editorial', headerStyle: 'banner', vars: BASE_VARS,
    fontFiles: [() => import('@fontsource/inter/latin-400.css'), () => import('@fontsource/inter/latin-700.css')],
    fontFamilies: ['Inter'],
  },
  cafe: {
    id: 'cafe', displayName: 'Warm Café', layout: 'menu', headerStyle: 'centered', vars: CAFE_VARS,
    fontFiles: [
      () => import('@fontsource/lora/latin-400.css'),
      () => import('@fontsource/lora/latin-700.css'),
      () => import('@fontsource/nunito/latin-400.css'),
      () => import('@fontsource/nunito/latin-700.css'),
    ],
    fontFamilies: ['Lora', 'Nunito'],
  },
  street: {
    id: 'street', displayName: 'Bold Street', layout: 'poster', headerStyle: 'split', vars: STREET_VARS,
    fontFiles: [
      () => import('@fontsource/archivo-black/latin-400.css'),
      () => import('@fontsource/inter/latin-400.css'),
      () => import('@fontsource/inter/latin-700.css'),
    ],
    fontFamilies: ['Archivo Black', 'Inter'],
  },
  dark: {
    id: 'dark', displayName: 'Dark Pro', layout: 'filmstrip', headerStyle: 'banner', vars: DARK_VARS,
    fontFiles: [
      () => import('@fontsource/space-grotesk/latin-400.css'),
      () => import('@fontsource/space-grotesk/latin-700.css'),
      () => import('@fontsource/inter/latin-400.css'),
      () => import('@fontsource/inter/latin-700.css'),
    ],
    fontFamilies: ['Space Grotesk', 'Inter'],
  },
}

/** Loads only this theme's font files. Failures are ignored; the fallback stack stays readable. */
export async function loadThemeFonts(def: ThemeDefinition): Promise<void> {
  await Promise.allSettled(def.fontFiles.map((load) => load()))
}

export function resolveTheme(themeId: string): ThemeDefinition {
  return THEME_REGISTRY[resolveCanonicalThemeId(themeId)]
}

/** Photo box in pixels, read from the theme's own variables so the img width/height match the CSS box. */
export function photoBoxOf(def: ThemeDefinition): { width: number; height: number } {
  return { width: parseInt(def.vars['--ps-photo-w'], 10), height: parseInt(def.vars['--ps-photo-h'], 10) }
}

/** Sets each theme variable on the element through style.setProperty (REQ-13.9). */
export function applyTheme(el: HTMLElement, def: ThemeDefinition): void {
  for (const name of THEME_VAR_NAMES) el.style.setProperty(name, def.vars[name])
}
