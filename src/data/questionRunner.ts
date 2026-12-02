import { evalFormula, FormulaError } from '../engine/formula'
import type { Context } from '../engine/formula'
import type { Question } from '../schema/stack'
import type { PocketStacksDB, RecordRow } from './db'
import { listRecords } from './repositories/recordsRepo'

// DS-QRY: evaluates a saved question entirely in-process. No network calls (REQ-3.6, REQ-9.6).

export interface QueryResult {
  rows: RecordRow[]
  total: number | string | null
}

type FieldRecord = Record<string, number | string>

/** Keeps only number/string values, which are what the formula Context accepts. */
function toFields(data: Record<string, unknown>): FieldRecord {
  const out: FieldRecord = {}
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'number' || typeof value === 'string') out[key] = value
  }
  return out
}

function compareValues(a: unknown, b: unknown): number {
  const aMissing = a === undefined || a === null
  const bMissing = b === undefined || b === null
  if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  const as = String(a)
  const bs = String(b)
  return as < bs ? -1 : as > bs ? 1 : 0
}

export async function runQuestion(
  question: Question,
  stackId: string,
  db: PocketStacksDB,
): Promise<QueryResult> {
  // 1. Load
  const allRows = await listRecords(db, stackId, question.from)
  const now = new Date()
  const allFields = allRows.map((r) => toFields(r.data))

  // 2. Filter
  let rows = allRows
  const where = question.where
  if (where !== undefined) {
    rows = allRows.filter((row, i) => {
      const ctx: Context = { fields: allFields[i] ?? {}, records: allFields, now }
      try {
        return evalFormula(where, ctx) !== 0
      } catch (err) {
        if (err instanceof FormulaError) {
          console.warn(`Question "${question.id}": where failed for record ${row.id}: ${err.message}`)
          return false
        }
        throw err
      }
    })
  }

  // 3. Sort (Array.prototype.sort is stable)
  const sort = question.sort
  if (sort !== undefined) {
    const sign = sort.dir === 'asc' ? 1 : -1
    rows = [...rows].sort((a, b) => sign * compareValues(a.data[sort.field], b.data[sort.field]))
  }

  // 4. Total
  let total: number | string | null = null
  const totalExpr = question.total
  if (totalExpr !== undefined) {
    const filteredFields = rows.map((r) => toFields(r.data))
    const ctx: Context = { fields: {}, records: filteredFields, now }
    try {
      total = evalFormula(totalExpr, ctx)
    } catch (err) {
      if (err instanceof FormulaError) {
        console.warn(`Question "${question.id}": total failed: ${err.message}`)
        total = null
      } else {
        throw err
      }
    }
  }

  // 5. No clauses: rows are returned unchanged in insertion order.
  return { rows, total }
}
