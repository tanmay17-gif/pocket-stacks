import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
import { useRows } from '../runtime'

export function TableC({
  component,
  records,
}: ComponentProps<Extract<Component, { type: 'table' }>>) {
  const rows = useRows(component.from, records)
  const cell = { border: '2px solid #000', padding: 8, textAlign: 'left' as const }
  return (
    <table style={{ border: '2px solid #000', borderCollapse: 'collapse', width: '100%' }}>
      <thead>
        <tr>
          {component.columns.map((c) => (
            <th key={c} className="font-pixel" style={cell}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {component.columns.map((c) => {
              const v = row[c]
              return (
                <td key={c} style={cell}>
                  {typeof v === 'string' || typeof v === 'number' ? String(v) : ''}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
