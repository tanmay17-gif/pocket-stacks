import type { ButtonAction, Stack } from '../schema/stack'
import type { Navigation } from './useNavigation'

export type ActionContext = {
  stack: Stack
  navigation: Navigation
  record: Record<string, unknown>
  setRecord: (r: Record<string, unknown>) => void
}

/** Runs actions in order. Never throws (REQ-RND-014). */
export function runActions(actions: ButtonAction[], ctx: ActionContext): void {
  for (const action of actions) {
    try {
      if (action.type === 'goto') {
        ctx.navigation.goto(action.card)
      } else {
        console.warn('Action not yet implemented:', action.type)
      }
    } catch (e) {
      console.warn('Action failed:', action.type, e)
    }
  }
}
