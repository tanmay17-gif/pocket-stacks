import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

export function TextC({ component }: ComponentProps<Extract<Component, { type: 'text' }>>) {
  return (
    <p className="font-body" style={{ fontSize: '1rem', margin: 0 }}>
      {component.content}
    </p>
  )
}
