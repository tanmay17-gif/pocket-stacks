import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

export function NumberInputC({
  component,
  record,
  setRecord,
}: ComponentProps<Extract<Component, { type: 'numberInput' }>>) {
  const raw = record?.[component.field]
  const value = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : ''
  return (
    <input
      type="number" inputMode="decimal" placeholder={component.placeholder}
      aria-label={component.field}
      value={value}
      onChange={(e) => setRecord?.({ ...record, [component.field]: e.target.value })}
      style={{ minHeight: 44, border: '2px solid #000', borderRadius: 0, background: '#fff', color: '#000', padding: '0 8px', fontSize: '1rem' }}
    />
  )
}
