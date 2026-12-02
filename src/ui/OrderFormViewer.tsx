import { useMemo, useState } from 'react'
import type { Stack } from '../schema/stack'
import type { Component } from '../schema/stack'
import type { Navigation } from '../engine/useNavigation'
import { TextInputC } from '../engine/components/TextInputC'
import { NumberInputC } from '../engine/components/NumberInputC'
import { DatePickerC } from '../engine/components/DatePickerC'
import { DropdownC } from '../engine/components/DropdownC'
import { CheckboxC } from '../engine/components/CheckboxC'
import type { Catalog, OrderData } from '../share/orderForm'

export interface OrderFormViewerProps {
  catalog: Catalog
  onSend?: (order: OrderData) => void
}

type Row = Record<string, unknown>

// The viewer has no card navigation; engine inputs only need a Navigation value.
const NOOP_NAV: Navigation = {
  currentCardId: '',
  goto: () => {},
  back: () => {},
  canGoBack: false,
}

/**
 * DS-ORDER viewer: a plain form for a recipient who opened an order link.
 * Viewer mode only: no build controls, edit handles, or long-press affordances.
 */
export function OrderFormViewer({ catalog, onSend }: OrderFormViewerProps) {
  const [values, setValues] = useState<Row>({})

  // DropdownC resolves options through stack.collections.
  const stack = useMemo(
    () =>
      ({
        schemaVersion: 1,
        name: catalog.collectionName,
        version: 1,
        collections: { [catalog.collectionName]: { fields: catalog.fields } },
        cards: [],
        questions: [],
      }) as Stack,
    [catalog],
  )

  const send = () => {
    onSend?.({
      catalogCollectionName: catalog.collectionName,
      fields: values,
      orderId: crypto.randomUUID(),
    })
  }

  return (
    <section
      className="retro-card"
      style={{
        background: '#fff',
        color: '#000',
        border: '2px solid #000',
        boxShadow: '3px 3px 0 #000',
        borderRadius: 0,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <h2 className="font-pixel" style={{ margin: 0, fontSize: '1.25rem' }}>
        {catalog.collectionName}
      </h2>
      {catalog.fields.map((field) => {
        let component: Component | null = null
        switch (field.type) {
          case 'text':
            component = { type: 'textInput', field: field.name }
            break
          case 'number':
          case 'money':
            component = { type: 'numberInput', field: field.name }
            break
          case 'date':
            component = { type: 'datePicker', field: field.name }
            break
          case 'dropdown':
            component = { type: 'dropdown', field: field.name }
            break
          case 'checkbox':
            component = { type: 'checkbox', field: field.name, label: field.label ?? field.name }
            break
          default:
            return null // photo and formula fields are not orderable
        }
        const shared = {
          stack,
          navigation: NOOP_NAV,
          record: values,
          setRecord: setValues,
        }
        return (
          <div key={field.name} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {field.type !== 'checkbox' && (
              <span className="font-pixel">
                {field.label ?? field.name}
                {field.required ? ' *' : ''}
              </span>
            )}
            {component.type === 'textInput' && <TextInputC component={component} {...shared} />}
            {component.type === 'numberInput' && <NumberInputC component={component} {...shared} />}
            {component.type === 'datePicker' && <DatePickerC component={component} {...shared} />}
            {component.type === 'dropdown' && <DropdownC component={component} {...shared} />}
            {component.type === 'checkbox' && <CheckboxC component={component} {...shared} />}
          </div>
        )
      })}
      <button type="button" className="retro-btn" onClick={send} style={{ minHeight: 44 }}>
        Send Order
      </button>
    </section>
  )
}
