import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
 import { runActions } from '../actions'
export function ButtonC({
  component,
  stack,
  navigation,
  record,
  setRecord,
}: ComponentProps<Extract<Component, { type: 'button' }>>) {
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
        })
      }
    >
      {component.label}
    </button>
  )
}
