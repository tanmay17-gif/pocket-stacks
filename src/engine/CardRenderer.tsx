import { useState } from 'react'
import type { Card, Component, Stack } from '../schema/stack'
import type { Navigation } from './useNavigation'
import { TextC } from './components/TextC'
import { TextInputC } from './components/TextInputC'
import { NumberInputC } from './components/NumberInputC'
import { DatePickerC } from './components/DatePickerC'
import { DropdownC } from './components/DropdownC'
import { CheckboxC } from './components/CheckboxC'
import { ButtonC } from './components/ButtonC'
import { ListC } from './components/ListC'
import { TableC } from './components/TableC'
import { ContainerC } from './components/ContainerC'
import { ImageC } from './components/ImageC'
import { PhotoC } from './components/PhotoC'
import { ChartC } from './components/ChartC'
import { TimerC } from './components/TimerC'
import { QrC } from './components/QrC'
import { FormC } from './components/FormC'
import { ComponentWrapper } from '../ui/BuildMode'
import { useRuntime } from './runtime'

export type Row = Record<string, unknown>

/** Props shared by every component renderer (DS-RND-004). */
export type ComponentProps<T> = {
  component: T
  stack: Stack
  navigation: Navigation
  records?: Row[]
  record?: Row
  setRecord?: (r: Row) => void
}

export type CardRendererProps = {
  card: Card
  stack: Stack
  navigation: Navigation
  records: Row[]
  setRecords: (r: Row[]) => void
}

type SwitchProps = {
  component: Component
  stack: Stack
  navigation: Navigation
  records?: Row[]
  record?: Row
  setRecord?: (r: Row) => void
}

function assertNever(x: never): null {
  console.warn('Unknown component', x)
  return null
}

/** Exhaustive over `component.type`; TypeScript enforces it. */
export function ComponentSwitch(props: SwitchProps) {
  const c = props.component
  const shared = {
    stack: props.stack,
    navigation: props.navigation,
    records: props.records,
    record: props.record,
    setRecord: props.setRecord,
  }
  switch (c.type) {
    case 'text':
      return <TextC component={c} {...shared} />
    case 'textInput':
      return <TextInputC component={c} {...shared} />
    case 'numberInput':
      return <NumberInputC component={c} {...shared} />
    case 'datePicker':
      return <DatePickerC component={c} {...shared} />
    case 'dropdown':
      return <DropdownC component={c} {...shared} />
    case 'checkbox':
      return <CheckboxC component={c} {...shared} />
    case 'button':
      return <ButtonC component={c} {...shared} />
    case 'list':
      return <ListC component={c} {...shared} />
    case 'table':
      return <TableC component={c} {...shared} />
    case 'container':
      return <ContainerC component={c} {...shared} />
    case 'image':
      return <ImageC component={c} {...shared} />
    case 'photo':
      return <PhotoC component={c} {...shared} />
    case 'chart':
      return <ChartC component={c} {...shared} />
    case 'timer':
      return <TimerC component={c} {...shared} />
    case 'qr':
      return <QrC component={c} {...shared} />
    case 'form':
      return <FormC component={c} {...shared} />
    default:
      return assertNever(c)
  }
}

export function CardRenderer({
  card,
  stack,
  navigation,
  records,
  setRecords: _setRecords,
}: CardRendererProps) {
  const [draft, setDraft] = useState<Row>({})
  const runtime = useRuntime()

  return (
    <div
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {navigation.canGoBack && (
          <button
            type="button"
            className="retro-btn"
            aria-label="Back"
            onClick={navigation.back}
            style={{ minHeight: 44, minWidth: 44 }}
          >
            ←
          </button>
        )}
        <h2 className="font-pixel" style={{ margin: 0, fontSize: '1.25rem' }}>
          {card.title}
        </h2>
      </div>
      {card.components.map((component, i) => {
        const node = (
          <ComponentSwitch
            component={component}
            stack={stack}
            navigation={navigation}
            records={records}
            record={draft}
            setRecord={setDraft}
          />
        )
        return runtime?.buildMode && runtime.onEditComponent ? (
          <ComponentWrapper
            key={i}
            component={component}
            onEdit={() => runtime.onEditComponent?.(component)}
          >
            {node}
          </ComponentWrapper>
        ) : (
          <div key={i}>{node}</div>
        )
      })}
    </div>
  )
}
