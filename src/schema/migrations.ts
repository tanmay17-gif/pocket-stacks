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
 * Version 4 allows a forkedFrom chain and storefront.copyPermission; it only stamps the version.
 * Version 5 adds optional storefront.coverImageId; it only stamps the version.
 */
import { LEGACY_THEME_MAP } from '../storefront/theme/themeIds'

export const CURRENT_SCHEMA_VERSION = 5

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

/** v3 to v4: forkedFrom may chain and storefront.copyPermission is introduced; no other field changes. */
export function migrateForkChainAndCopyPermission(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  return { ...(raw as Record<string, unknown>), schemaVersion: 4 }
}

/** v4 to v5: optional storefront.coverImageId is introduced; only the version is stamped. */
export function migrateCoverImageId(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  return { ...(raw as Record<string, unknown>), schemaVersion: 5 }
}

/** Keyed by from-version: MIGRATIONS[n] rewrites version n into n + 1. */
const MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  1: migrateStorefrontAdd,
  2: migrateThemeIdToCanonical,
  3: migrateForkChainAndCopyPermission,
  4: migrateCoverImageId,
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
