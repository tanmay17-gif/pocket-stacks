import type { PocketStacksDB } from '../db'

// DS-REPO: db is the first parameter so tests can inject a fake-indexeddb
// backed instance (REQ-9.5).

/** Returns the stored value for `key`, or undefined when unset. */
export async function getSetting(
  db: PocketStacksDB,
  key: string,
): Promise<string | undefined> {
  const row = await db.settings.get(key)
  return row?.value
}

/** Creates or overwrites the setting for `key`. */
export async function setSetting(
  db: PocketStacksDB,
  key: string,
  value: string,
): Promise<void> {
  await db.settings.put({ key, value })
}
