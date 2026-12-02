import { createContext, useContext } from 'react'
import type { PocketStacksDB } from '../data/db'
import type { Component } from '../schema/stack'

export type Row = Record<string, unknown>

/** Live data and handles the engine needs once a stack is stored on the device. */
export type Runtime = {
  db: PocketStacksDB
  stackId: string
  /** Rows per collection name and per saved-question id. */
  data: Record<string, Row[]>
  toast: (message: string) => void
  /** When true, a long press on a component opens its edit sheet. */
  buildMode: boolean
  onEditComponent?: (component: Component) => void
}

export const RuntimeContext = createContext<Runtime | null>(null)

export function useRuntime(): Runtime | null {
  return useContext(RuntimeContext)
}

/** Rows for a list/table/chart: live device data when stored, else the given fallback. */
export function useRows(from: string, fallback: Row[] | undefined): Row[] {
  const runtime = useRuntime()
  return runtime?.data[from] ?? fallback ?? []
}
