import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
import { runActions } from '../actions'
import { useRuntime } from '../runtime'

export function ButtonC({
  component,
  stack,
  navigation,
  record,
  setRecord,
}: ComponentProps<Extract<Component, { type: 'button' }>>) {
  const runtime = useRuntime()
  return (
    <button
      type="button"
      className="retro-btn"
      style={{ minHeight: 44 }}
      onClick={() =>
        void runActions(component.actions, {
          stack,
          navigation,
          record: record ?? {},
          setRecord: setRecord ?? (() => {}),
          db: runtime?.db,
          stackId: runtime?.stackId,
          toast: runtime?.toast,
        }).then(() => {
          // A saved form starts blank again.
          if (component.actions.some((a) => a.type === 'save')) setRecord?.({})
        })
      }
    >
      {component.label}
    </button>
  )
}
