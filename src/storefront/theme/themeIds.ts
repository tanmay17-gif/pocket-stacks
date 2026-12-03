/**
 * Pure theme-id data and resolution. No DOM, CSS or font imports, so the
 * schema migrations and the infra typecheck can import it safely.
 */
export const CANONICAL_THEME_IDS = ['classic', 'modern', 'cafe', 'street', 'dark'] as const
export type CanonicalThemeId = (typeof CANONICAL_THEME_IDS)[number]

export const LEGACY_THEME_MAP: Readonly<Record<string, CanonicalThemeId>> = {
  default: 'modern',
  warm: 'cafe',
  dark: 'dark',
}

export const FALLBACK_THEME_ID: CanonicalThemeId = 'modern'

/** Total: any string, including '__proto__' and 'constructor', maps to one of the five ids. */
export function resolveCanonicalThemeId(themeId: string): CanonicalThemeId {
  if (typeof themeId !== 'string') return FALLBACK_THEME_ID
  if ((CANONICAL_THEME_IDS as readonly string[]).includes(themeId)) return themeId as CanonicalThemeId
  if (Object.hasOwn(LEGACY_THEME_MAP, themeId)) return LEGACY_THEME_MAP[themeId] as CanonicalThemeId
  return FALLBACK_THEME_ID
}
