import type { Patch } from '../data/db'

/** One position on the Rewind_Slider. */
export interface RewindStep {
  /** Version id, or null for the current Stack (right end). */
  versionId: string | null
  /** ISO 8601 time of the step; absent text is shown for the current Stack. */
  createdAt: string | null
  patch: Patch | null
}

/** Readable label for a patch (REQ-15.2). Never shows the raw type name. */
export function patchLabel(patch: Patch): string {
  switch (patch.type) {
    case 'addField':
      return `Added field ${patch.field.name}`
    case 'removeField':
      return `Removed field ${patch.fieldName}`
    case 'renameCard':
      return `Renamed card to ${patch.newTitle}`
    case 'addComponent':
      return 'Added a block'
    case 'removeComponent':
      return 'Removed a block'
    case 'updateComponent':
      return 'Changed a block'
    case 'setFormula':
      return `Changed formula ${patch.fieldName}`
    case 'addQuestion':
      return 'Added a question'
    case 'removeQuestion':
      return 'Removed a question'
    case 'setStorefront':
      return 'Changed the shop'
    case 'updateProduct':
      return `Changed product ${patch.product.name}`
    case 'restoreStack':
      return 'Restored an earlier version'
    default: {
      const exhaustive: never = patch
      void exhaustive
      return 'Changed the app'
    }
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

/** Text for `aria-valuetext` and the visible caption: time plus patch summary. */
export function stepText(step: RewindStep): string {
  if (step.versionId === null || step.patch === null || step.createdAt === null) {
    return 'Now, current version'
  }
  return `${formatTime(step.createdAt)}, ${patchLabel(step.patch)}`
}

export interface RewindSliderProps {
  /** Oldest first; the current Stack is the last step. */
  steps: readonly RewindStep[]
  value: number
  onChange: (index: number) => void
  disabled?: boolean
}

const css = `
.rewind-slider { display: block; box-sizing: border-box; width: 100%; max-width: 100%; min-height: 44px; height: 44px; margin: 0; padding: 0; cursor: pointer; }
.rewind-slider:focus-visible { outline: 3px solid #000; outline-offset: 2px; }
.rewind-slider:disabled { cursor: not-allowed; }
`

/** Native range input: one step per saved version plus the current Stack (REQ-15.1, 15.2, 15.14). */
export function RewindSlider({ steps, value, onChange, disabled = false }: RewindSliderProps) {
  const max = Math.max(0, steps.length - 1)
  const current = Math.min(Math.max(0, value), max)
  const step = steps[current]
  return (
    <>
      <style>{css}</style>
      <input
        type="range"
        className="rewind-slider"
        aria-label="Rewind"
        min={0}
        max={max}
        step={1}
        value={current}
        disabled={disabled}
        aria-valuetext={step ? stepText(step) : undefined}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </>
  )
}
