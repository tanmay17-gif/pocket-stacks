import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
import { useRows } from '../runtime'

function rowLabel(row: Record<string, unknown>): string {
  const parts = Object.entries(row).filter(([k]) => k !== 'id').map(([, v]) => v).filter((v) => typeof v === 'string' || typeof v === 'number')
  return parts.slice(0, 2).join(' · ') || '(empty)'
}

export function ListC({
  component,
  navigation,
  records,
}: ComponentProps<Extract<Component, { type: 'list' }>>) {
  const rows = useRows(component.from, records).slice(0, component.limit ?? 20)
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rows.map((row, i) => (
        <li key={i}>
          <button
            type="button"
            className="retro-btn"
            style={{ width: '100%', minHeight: 44, textAlign: 'left' }}
            onClick={() => navigation.goto(component.card)}
          >
            {rowLabel(row)}
          </button>
        </li>
      ))}
    </ul>
  )
}
