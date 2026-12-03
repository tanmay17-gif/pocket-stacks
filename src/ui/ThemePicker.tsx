import { useRef, type CSSProperties, type KeyboardEvent } from 'react'
import { CANONICAL_THEME_IDS, THEME_REGISTRY, resolveCanonicalThemeId, type CanonicalThemeId } from '../storefront/theme/themes'

const OPTION: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 44,
  minHeight: 44,
  padding: '0 8px',
  border: '2px solid #000',
  borderRadius: 0,
  font: 'inherit',
  fontSize: 16,
  textAlign: 'left',
  cursor: 'pointer',
}

/**
 * Single-choice group of the five themes. A legacy id shows its mapped option as selected (REQ-7.11).
 * Roving tabindex: Tab enters on the selected option, arrow keys move and select, Space/Enter select.
 */
export function ThemePicker({ value, onChange }: { value: string; onChange: (id: CanonicalThemeId) => void }) {
  const selected = resolveCanonicalThemeId(value)
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})

  const move = (from: number, step: number) => {
    const next = CANONICAL_THEME_IDS[(from + step + CANONICAL_THEME_IDS.length) % CANONICAL_THEME_IDS.length]!
    onChange(next)
    refs.current[next]?.focus()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault()
      move(index, 1)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault()
      move(index, -1)
    }
  }

  return (
    <div role="radiogroup" aria-label="Theme" style={{ display: 'grid', gap: 8, marginTop: 4 }}>
      {CANONICAL_THEME_IDS.map((id, index) => {
        const def = THEME_REGISTRY[id]
        const isSelected = id === selected
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            data-theme-option={id}
            style={{
              ...OPTION,
              background: isSelected ? '#000' : '#fff',
              color: isSelected ? '#fff' : '#000',
              boxShadow: isSelected ? 'inset 0 0 0 2px #fff' : 'none',
            }}
            onClick={() => onChange(id)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            <span
              aria-hidden="true"
              data-swatch={id}
              style={{
                flex: 'none',
                width: 28,
                height: 28,
                border: '2px solid #888',
                background: `linear-gradient(135deg, ${def.vars['--ps-color-bg']} 50%, ${def.vars['--ps-color-primary']} 50%)`,
              }}
            />
            <span style={{ flex: 1, minWidth: 0 }}>{def.displayName}</span>
            {isSelected && <span aria-hidden="true">✓</span>}
          </button>
        )
      })}
    </div>
  )
}
