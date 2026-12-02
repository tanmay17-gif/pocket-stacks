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
 * Version 1 is the first and current version, so `migrate` is a no-op.
 */
export const CURRENT_SCHEMA_VERSION = 1

export function migrate(raw: unknown, _fromVersion: number): unknown {
  return raw
}
