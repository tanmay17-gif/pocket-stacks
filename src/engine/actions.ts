import type { ButtonAction, Stack } from '../schema/stack'
import type { PocketStacksDB } from '../data/db'
import {
  handleDelete,
  handleSave,
  handleSet,
  handleUpdate,
} from '../data/actionHandlers'
import type { Navigation } from './useNavigation'

export type ActionContext = {
  stack: Stack
  navigation: Navigation
  record: Record<string, unknown>
  setRecord: (r: Record<string, unknown>) => void
  /** Data layer handles; required for save/update/delete. */
  db?: PocketStacksDB
  stackId?: string
  /** Surfaces a plain-English error to the user. Defaults to console.error. */
  toast?: (message: string) => void
}

/**
 * Runs actions in order. Never throws (REQ-RND-014). A failing action is
 * reported via ctx.toast and the remaining actions still run (REQ-2.1–2.4).
 */
export async function runActions(
  actions: ButtonAction[],
  ctx: ActionContext,
): Promise<void> {
  const toast = ctx.toast ?? ((m: string) => console.error(m))
  let record = ctx.record
  for (const action of actions) {
    try {
      switch (action.type) {
        case 'goto':
          ctx.navigation.goto(action.card)
          break
        case 'save':
        case 'update':
        case 'delete': {
          if (!ctx.db || !ctx.stackId) {
            throw new Error('Could not reach your saved data.')
          }
          if (action.type === 'save') {
            await handleSave(action, record, ctx.stackId, ctx.db)
          } else if (action.type === 'update') {
            await handleUpdate(action, record, ctx.stackId, ctx.db)
          } else {
            await handleDelete(action, ctx.stackId, ctx.db)
          }
          break
        }
        case 'set':
          record = handleSet(action, record)
          ctx.setRecord(record)
          break
        default:
          console.warn('Action not yet implemented:', action.type)
      }
    } catch (e) {
      console.warn('Action failed:', action.type, e)
      toast(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }
}
