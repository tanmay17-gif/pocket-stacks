import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import type { Row } from '../engine/runtime'
import type { Stack } from '../schema/stack'
import type { PocketStacksDB } from './db'
import { runQuestion } from './questionRunner'

/** Live rows for every collection and saved question of one stack. Updates after any write. */
export function useStackData(db: PocketStacksDB, stackId: string, stack: Stack): Record<string, Row[]> {
  const [data, setData] = useState<Record<string, Row[]>>({})

  useEffect(() => {
    const sub = liveQuery(async () => {
      const rows = await db.records.where('stackId').equals(stackId).toArray()
      const out: Record<string, Row[]> = {}
      for (const name of Object.keys(stack.collections)) out[name] = []
      for (const r of rows) {
        ;(out[r.collectionName] ??= []).push({ ...r.data, id: r.id })
      }
      for (const q of stack.questions ?? []) {
        try {
          const res = await runQuestion(q, stackId, db)
          out[q.id] = res.rows.map((r) => ({ ...r.data, id: r.id }))
        } catch {
          out[q.id] = []
        }
      }
      return out
    }).subscribe({ next: setData, error: (e) => console.error('data query failed', e) })
    return () => sub.unsubscribe()
  }, [db, stackId, stack])

  return data
}
