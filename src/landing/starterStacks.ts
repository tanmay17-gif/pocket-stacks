import cafe from '../stacks/cafe.json'
import tailorTracker from '../stacks/tailor-tracker.json'
import salon from '../stacks/salon.json'
import grocery from '../stacks/grocery.json'

/** One bundled Starter_Stack and the fixed Dexie id it is stored under. */
export interface StarterStack {
  id: string
  module: unknown
}

/** All Starter_Stacks shipped in `src/stacks/`, in Gallery order (REQ-3.1, 3.3). */
export const STARTER_STACKS: readonly StarterStack[] = [
  { id: 'starter-cafe', module: cafe },
  { id: 'starter-tailor-tracker', module: tailorTracker },
  { id: 'starter-salon', module: salon },
  { id: 'starter-grocery', module: grocery },
]
