import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

export function PhotoC({
  component,
  record,
  setRecord,
}: ComponentProps<Extract<Component, { type: 'photo' }>>) {
  return (
    <input
      type="file"
      accept="image/*"
      capture="environment"
      aria-label={component.field}
      onChange={(e) => setRecord?.({ ...record, [component.field]: e.target.files?.[0]?.name ?? '' })}
      style={{ minHeight: 44, fontSize: '1rem' }}
    />
  )
}
