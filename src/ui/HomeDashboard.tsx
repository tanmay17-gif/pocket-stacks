import { liveQuery } from 'dexie'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../data/db'
import type { RecordRow, StackRow } from '../data/db'
import { listStacks } from '../data/repositories/stacksRepo'
import { FamilyLine } from './FamilyLine'
import { buildReminderLink, computeDashboardFigures } from '../storefront/homeDashboard'

const TAP: React.CSSProperties = {
  minHeight: 'var(--ps-tap-min, 44px)',
  minWidth: 'var(--ps-tap-min, 44px)',
}

function todayString(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function money(minorUnits: number): string {
  return (minorUnits / 100).toFixed(2)
}

function isUnpaid(r: RecordRow): boolean {
  const d = r.data
  if (d['cancelled'] === true || d['status'] === 'cancelled') return false
  return 'paid' in d && d['paid'] !== true && typeof d['total'] === 'number'
}

function useAllRecords(): RecordRow[] {
  const [rows, setRows] = useState<RecordRow[]>([])
  useEffect(() => {
    const sub = liveQuery(() => db.records.toArray()).subscribe({ next: setRows })
    return () => sub.unsubscribe()
  }, [])
  return rows
}

function useAllStacks(): StackRow[] {
  const [rows, setRows] = useState<StackRow[]>([])
  useEffect(() => {
    const sub = liveQuery(() => listStacks(db)).subscribe({ next: setRows })
    return () => sub.unsubscribe()
  }, [])
  return rows
}

const cell: React.CSSProperties = { border: '2px solid #000', padding: 8, flex: '1 1 90px', minWidth: 0 }

/** Home_Dashboard section (Requirements 8.1, 8.2, 8.3, 8.5, 8.8). Reads local data only. */
export function HomeDashboard() {
  const records = useAllRecords()
  const copies = useAllStacks().filter((r) => r.stack.forkedFrom !== undefined)
  const today = todayString()
  const figures = useMemo(() => computeDashboardFigures(records, today), [records, today])
  const unpaid = useMemo(() => records.filter(isUnpaid), [records])

  return (
    <section aria-label="Dashboard" style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <div style={cell}>
          <p className="font-body" style={{ margin: 0 }}>New orders</p>
          <strong className="font-pixel">{figures.newOrderCount}</strong>
        </div>
        <div style={cell}>
          <p className="font-body" style={{ margin: 0 }}>Today&apos;s sales</p>
          <strong className="font-pixel">{money(figures.todaysSalesMinorUnits)}</strong>
        </div>
        <div style={cell}>
          <p className="font-body" style={{ margin: 0 }}>Unpaid</p>
          <strong className="font-pixel">{money(figures.unpaidTotalMinorUnits)}</strong>
        </div>
      </div>
      {copies.length > 0 && (
        <ul aria-label="Copies" style={{ listStyle: 'none', margin: '0 0 8px', padding: 0 }}>
          {copies.map((r) => (
            <li key={r.id}>
              <span className="font-body">{r.name}</span>
              <FamilyLine forkedFrom={r.stack.forkedFrom} />
            </li>
          ))}
        </ul>
      )}
      {unpaid.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {unpaid.map((r) => {
            const name = typeof r.data['customerName'] === 'string' ? r.data['customerName'] : 'Unpaid entry'
            return (
              <li key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                <span className="font-body">
                  {name} · {money(r.data['total'] as number)}
                </span>
                {/* The app only opens the link; the owner taps Send in WhatsApp (8.6). */}
                <a
                  className="retro-btn"
                  style={{ ...TAP, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}
                  href={buildReminderLink(r)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Send reminder to ${name}`}
                >
                  REMIND
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
