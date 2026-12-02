import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

export function DropdownC({
  component,
  stack,
  record,
  setRecord,
}: ComponentProps<Extract<Component, { type: 'dropdown' }>>) {
  let options: string[] = []
  for (const col of Object.values(stack.collections)) {
    const f = col.fields.find((x) => x.name === component.field)
    if (f && f.type === 'dropdown') {
      options = f.options
      break
    }
  }
  const raw = record?.[component.field]
  const value = typeof raw === 'string' ? raw : ''
  return (
    <select
      aria-label={component.field}
      value={value}
      onChange={(e) => setRecord?.({ ...record, [component.field]: e.target.value })}
      style={{ minHeight: 44, border: '2px solid #000', borderRadius: 0, background: '#fff', color: '#000', fontSize: '1rem' }}
    >
      <option value=""></option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  )
}
