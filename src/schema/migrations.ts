/**
 * Schema migrations.
 *
 * Pattern: every schema change bumps CURRENT_SCHEMA_VERSION and adds a pure
 * function `migrateVNtoVN+1(raw: unknown): unknown` that rewrites a stack of
 * version N into version N+1 (rename keys, fill defaults, etc.). `migrate`
 * chains them in order, starting at `fromVersion`:
 *
 *   let v = fromVersion
 *   let out = raw
 *   while (v < CURRENT_SCHEMA_VERSION) {
 *     out = MIGRATIONS[v](out)   // e.g. MIGRATIONS[1] = migrateV1toV2
 *     v++
 *   }
 *
 * A migration that throws makes `loadStack` fail, so a stack is never
 * partially migrated. `StackSchema.parse` always runs after migration.
 *
 * Version 2 adds the optional `storefront`. Migrating 1 to 2 only stamps the
 * new schemaVersion; existing data is untouched and no storefront is added.
 * Version 3 rewrites a legacy storefront.themeId to its canonical id.
 */
import { LEGACY_THEME_MAP } from '../storefront/theme/themeIds'

export const CURRENT_SCHEMA_VERSION = 3

/** v1 to v2: the optional `storefront` field is introduced; nothing else changes. */
export function migrateStorefrontAdd(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  return { ...(raw as Record<string, unknown>), schemaVersion: 2 }
}

/** v2 to v3: rewrites a legacy storefront.themeId to its canonical id; everything else is untouched. */
export function migrateThemeIdToCanonical(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  const obj = raw as Record<string, unknown>
  const sf = obj.storefront
  if (typeof sf !== 'object' || sf === null || Array.isArray(sf)) return { ...obj, schemaVersion: 3 }
  const themeId = (sf as Record<string, unknown>).themeId
  const mapped =
    typeof themeId === 'string' && Object.hasOwn(LEGACY_THEME_MAP, themeId) ? LEGACY_THEME_MAP[themeId] : themeId
  return { ...obj, schemaVersion: 3, storefront: { ...sf, themeId: mapped } }
}

/** Keyed by from-version: MIGRATIONS[n] rewrites version n into n + 1. */
const MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  1: migrateStorefrontAdd,
  2: migrateThemeIdToCanonical,
}

export function migrate(raw: unknown, fromVersion: number): unknown {
  let out = raw
  for (let v = fromVersion; v < CURRENT_SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v]
    if (!step) return out
    out = step(out)
  }
  return out
}
