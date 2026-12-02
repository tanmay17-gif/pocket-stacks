import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
 import { ComponentSwitch } from '../CardRenderer'
/** customerName -> Customer Name */
function humanize(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function FormC({
  component,
  stack,
  ...rest
}: ComponentProps<Extract<Component, { type: 'form' }>>) {
  const defs = stack.collections[component.collection]?.fields ?? []
  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      {component.fields.map((name) => {
        const def = defs.find((f) => f.name === name)
        const label = def?.label ?? humanize(name)
        let inner: Component | null = null
        switch (def?.type) {
          case 'number':
          case 'money':
            inner = { type: 'numberInput', field: name }
            break
          case 'date':
            inner = { type: 'datePicker', field: name }
            break
          case 'dropdown':
            inner = { type: 'dropdown', field: name }
            break
          case 'checkbox':
            inner = { type: 'checkbox', field: name, label }
            break
          case 'photo':
            inner = { type: 'photo', field: name }
            break
          case 'formula':
            inner = null
            break
          default:
            inner = { type: 'textInput', field: name }
        }
        if (!inner) return null
        return (
          <div key={name} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {inner.type !== 'checkbox' && <span className="font-pixel">{label}</span>}
            <ComponentSwitch component={inner} stack={stack} {...rest} />
          </div>
        )
      })}
    </form>
  )
}
