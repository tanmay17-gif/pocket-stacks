import cafe from '../stacks/cafe.json'
import tailorTracker from '../stacks/tailor-tracker.json'
import { loadStack } from '../schema/stack'
import type { PocketStacksDB } from './db'
import { getSetting, setSetting } from './repositories/settingsRepo'
import { getStack, saveStack } from './repositories/stacksRepo'

export const TAILOR_STARTER_ID = 'starter-tailor-tracker'
export const CAFE_STARTER_ID = 'starter-cafe'
const CAFE_SEEDED_KEY = 'seeded.starter-cafe'

/**
 * Installs the starter apps. The tailor app goes in only on a first launch (an empty database). The café app
 * goes in once per device, also for existing users, and is not brought back if the user deletes it.
 */
export async function seedStarters(db: PocketStacksDB): Promise<void> {
  const now = new Date().toISOString()
  if ((await db.stacks.count()) === 0) {
    const stack = loadStack(tailorTracker)
    await saveStack(db, { id: TAILOR_STARTER_ID, name: stack.name, stack, createdAt: now })
  }
  if ((await getSetting(db, CAFE_SEEDED_KEY)) === undefined) {
    if (!(await getStack(db, CAFE_STARTER_ID))) {
      const stack = loadStack(cafe)
      await saveStack(db, { id: CAFE_STARTER_ID, name: stack.name, stack, createdAt: now })
    }
    await setSetting(db, CAFE_SEEDED_KEY, now)
  }
}
