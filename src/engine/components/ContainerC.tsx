import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
 import { ComponentSwitch } from '../CardRenderer'
export function ContainerC({
  component,
  ...rest
}: ComponentProps<Extract<Component, { type: 'container' }>>) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {component.components.map((c, i) => (
        <ComponentSwitch key={i} component={c} {...rest} />
      ))}
    </div>
  )
}
