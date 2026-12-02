// The only file with literal style values for the Customer_Page (REQ-13.8).
// `themeId` comes from untrusted storefront data. It is only a key into the
// static THEMES map and never goes into a CSS string, class name or URL.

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
] as const

export type ThemeVarName = (typeof THEME_VAR_NAMES)[number]
export type ThemeVars = Record<ThemeVarName, string>

export const DEFAULT_THEME_ID = 'default'

export const DEFAULT_THEME: ThemeVars = {
  '--ps-color-bg': '#f7f7f5',
  '--ps-color-surface': '#ffffff',
  '--ps-color-text': '#1f2328',
  '--ps-color-text-muted': '#5b636b',
  '--ps-color-primary': '#0f766e',
  '--ps-color-on-primary': '#ffffff',
  '--ps-color-border': '#d8dbdf',
  '--ps-color-danger': '#b42318',
  '--ps-color-success': '#15803d',
  '--ps-color-disabled': '#9aa1a8',
  '--ps-font-body': 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  '--ps-font-heading': 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  '--ps-font-size-sm': '0.875rem',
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
  '--ps-card-min': '160px',
  '--ps-bar-height': '64px',
}

const WARM_THEME: ThemeVars = {
  ...DEFAULT_THEME,
  '--ps-color-bg': '#fff8f0',
  '--ps-color-primary': '#c2410c',
  '--ps-color-border': '#ecd9c6',
}

const DARK_THEME: ThemeVars = {
  ...DEFAULT_THEME,
  '--ps-color-bg': '#14161a',
  '--ps-color-surface': '#1f2329',
  '--ps-color-text': '#eef0f2',
  '--ps-color-text-muted': '#a3abb3',
  '--ps-color-primary': '#2dd4bf',
  '--ps-color-on-primary': '#0b1514',
  '--ps-color-border': '#343a42',
  '--ps-color-disabled': '#6b737b',
}

export const THEMES: Readonly<Record<string, ThemeVars>> = {
  [DEFAULT_THEME_ID]: DEFAULT_THEME,
  warm: WARM_THEME,
  dark: DARK_THEME,
}

/** The id that resolveTheme actually uses; 'default' for unknown ids. Safe for a data attribute. */
export function resolveThemeId(themeId: string): string {
  return typeof themeId === 'string' && Object.hasOwn(THEMES, themeId) ? themeId : DEFAULT_THEME_ID
}

/** Unknown ids, including '__proto__' and 'constructor', fall back to DEFAULT_THEME (REQ-13.10). */
export function resolveTheme(themeId: string): ThemeVars {
  return THEMES[resolveThemeId(themeId)] ?? DEFAULT_THEME
}

/** Sets each theme variable on the element through style.setProperty (REQ-13.9). */
export function applyTheme(el: HTMLElement, vars: ThemeVars): void {
  for (const name of THEME_VAR_NAMES) el.style.setProperty(name, vars[name])
}
