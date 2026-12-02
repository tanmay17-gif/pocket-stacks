import { useEffect, useId, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Patch, PocketStacksDB } from '../data/db'
import { getSetting, setSetting } from '../data/repositories/settingsRepo'
import { applyPatch } from '../data/versionHistory'
import { ComponentSchema, type Component, type Stack } from '../schema/stack'

export interface EditSheetProps {
  component: Component
  stack: Stack
  db: PocketStacksDB
  stackId: string
  onConfirm: (patch: Patch) => void
  onDismiss: () => void
}

const HINT_KEY = 'buildModeHintSeen'

/** Properties whose values are nested structures not editable as a plain input. */
const NON_SCALAR_KEYS = new Set(['type', 'actions', 'components'])

/** Allowed values for enum-typed properties, rendered as `<select>`. */
const ENUM_OPTIONS: Record<string, readonly string[]> = {
  kind: ['bar', 'line'],
}

const INPUT_STYLE: CSSProperties = {
  minHeight: '44px',
  boxSizing: 'border-box',
  width: '100%',
  padding: '0 8px',
  border: '2px solid #000',
  borderRadius: 0,
  background: '#fff',
  font: 'inherit',
}

type DraftValue = string | number | string[] | undefined

/** Finds the card and index holding `component` (by identity, then by value). */
function locateComponent(
  stack: Stack,
  component: Component,
): { cardId: string; componentIndex: number } | undefined {
  for (const card of stack.cards) {
    const i = card.components.indexOf(component)
    if (i >= 0) return { cardId: card.id, componentIndex: i }
  }
  const serialised = JSON.stringify(component)
  for (const card of stack.cards) {
    const i = card.components.findIndex((c) => JSON.stringify(c) === serialised)
    if (i >= 0) return { cardId: card.id, componentIndex: i }
  }
  return undefined
}

/**
 * DS-BUILD: modal Edit Sheet for a component. Renders one labelled input or
 * select per editable property (REQ-4.3, REQ-4.4) with retro styling
 * (REQ-4.7), 44 px minimum field height (REQ-4.8) and a body scroll lock
 * while open (REQ-4.10). Confirm validates, applies an updateComponent patch
 * and calls onConfirm (REQ-4.5); dismiss calls onDismiss with no DB write
 * (REQ-4.6).
 */
export function EditSheet({
  component,
  stack,
  db,
  stackId,
  onConfirm,
  onDismiss,
}: EditSheetProps) {
  const idPrefix = useId()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Record<string, DraftValue>>(() => ({
    ...(component as Record<string, DraftValue>),
  }))

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  // REQ-4.9: one-time hint on the first Build Mode trigger.
  const [showHint, setShowHint] = useState(false)
  useEffect(() => {
    // No cancellation guard: under StrictMode the first run writes the flag,
    // and a guarded run would leave the second run seeing it as already seen.
    void (async () => {
      try {
        const seen = await getSetting(db, HINT_KEY)
        if (seen) return
        setShowHint(true)
        await setSetting(db, HINT_KEY, '1')
      } catch {
        // Hint is non-essential; ignore storage failures.
      }
    })()
  }, [db])

  const setField = (key: string, value: DraftValue): void => {
    setDraft((d) => ({ ...d, [key]: value }))
  }

  const handleConfirm = async (): Promise<void> => {
    setError(null)
    const parsed = ComponentSchema.safeParse(draft)
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join('; '))
      return
    }
    const location = locateComponent(stack, component)
    if (!location) {
      setError('Component not found in stack.')
      return
    }
    const edited = parsed.data
    const patch: Patch = {
      type: 'updateComponent',
      ...location,
      component: edited,
      previous: component,
    }
    const inversePatch: Patch = {
      type: 'updateComponent',
      ...location,
      component: component,
      previous: edited,
    }
    setBusy(true)
    try {
      await applyPatch(stackId, patch, inversePatch, db)
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Could not save changes.')
      return
    }
    setBusy(false)
    onConfirm(patch)
  }

  const keys = Object.keys(draft).filter((k) => !NON_SCALAR_KEYS.has(k))

  return (
    <div
      className="dither"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        overscrollBehavior: 'contain',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        style={{
          background: '#fff',
          border: '2px solid #000',
          boxShadow: '3px 3px 0 #000',
          borderRadius: 0,
          width: '100%',
          maxWidth: '420px',
          maxHeight: '100%',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          padding: '16px',
          boxSizing: 'border-box',
        }}
      >
        <h2
          id={`${idPrefix}-title`}
          className="font-pixel"
          style={{ margin: '0 0 16px', fontFamily: 'var(--font-pixel)', fontSize: '16px' }}
        >
          {component.type}
        </h2>
        {showHint && (
          <div
            role="status"
            style={{
              marginBottom: '12px',
              padding: '8px',
              border: '2px solid #000',
              borderRadius: 0,
              background: '#fff',
            }}
          >
            Tip: press and hold any component to edit it.
          </div>
        )}
        {keys.map((key) => {
          const id = `${idPrefix}-${key}`
          const value = draft[key]
          const options = ENUM_OPTIONS[key]
          return (
            <div key={key} style={{ marginBottom: '12px' }}>
              <label htmlFor={id} style={{ display: 'block', marginBottom: '4px' }}>
                {key}
              </label>
              {options ? (
                <select
                  id={id}
                  style={INPUT_STYLE}
                  value={typeof value === 'string' ? value : ''}
                  onChange={(e) => setField(key, e.target.value)}
                >
                  {options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : Array.isArray(value) ? (
                <input
                  id={id}
                  type="text"
                  style={INPUT_STYLE}
                  value={value.join(', ')}
                  onChange={(e) =>
                    setField(
                      key,
                      e.target.value === ''
                        ? []
                        : e.target.value.split(',').map((s) => s.trim()),
                    )
                  }
                />
              ) : typeof value === 'number' ? (
                <input
                  id={id}
                  type="number"
                  style={INPUT_STYLE}
                  value={value}
                  onChange={(e) =>
                    setField(
                      key,
                      e.target.value === '' ? undefined : Number(e.target.value),
                    )
                  }
                />
              ) : (
                <input
                  id={id}
                  type="text"
                  style={INPUT_STYLE}
                  value={typeof value === 'string' ? value : ''}
                  onChange={(e) => setField(key, e.target.value)}
                />
              )}
            </div>
          )
        })}
        {error && (
          <p role="alert" style={{ margin: '0 0 12px' }}>
            {error}
          </p>
        )}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="retro-btn"
            style={{ minHeight: '44px', flex: 1 }}
            onClick={onDismiss}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="retro-btn"
            style={{ minHeight: '44px', flex: 1 }}
            onClick={() => void handleConfirm()}
            disabled={busy}
          >
            Confirm
          </button>
        </div>
      </div>
    </div>
  )
}
