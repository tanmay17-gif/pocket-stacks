import type { PocketStacksDB } from '../data/db'
import { getSetting, setSetting } from '../data/repositories/settingsRepo'

// DS-TOKEN: one anonymous UUID v4 per device, stored in the settings table.

const DEVICE_TOKEN_KEY = 'deviceToken'

export const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * Returns the stored device token if it is a valid UUID v4 (REQ-7.2).
 * Otherwise generates a new one, persists it, and returns it
 * (REQ-7.1, REQ-7.6).
 */
export async function getOrCreateDeviceToken(
  db: PocketStacksDB,
): Promise<string> {
  const stored = await getSetting(db, DEVICE_TOKEN_KEY)
  if (stored !== undefined && UUID_V4_RE.test(stored)) return stored

  const token = crypto.randomUUID()
  await setSetting(db, DEVICE_TOKEN_KEY, token)
  return token
}
