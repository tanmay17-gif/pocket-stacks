import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

export function CheckboxC({
  component,
  record,
  setRecord,
}: ComponentProps<Extract<Component, { type: 'checkbox' }>>) {
  return (
    <label
      className="font-pixel"
      style={{ minHeight: 44, display: 'flex', alignItems: 'center', gap: 8 }}
    >
      <input
        type="checkbox"
        checked={record?.[component.field] === true}
        onChange={(e) => setRecord?.({ ...record, [component.field]: e.target.checked })}
        style={{ width: 24, height: 24, accentColor: '#000' }}
      />
      {component.label ?? component.field}
    </label>
  )
}
