// Home_Dashboard figures and Reminder_Links (REQ-8.1 to 8.7).
// Everything is computed from Local_Records; no network request is made (REQ-8.4).
// The app only opens the link; the owner taps Send in WhatsApp (REQ-8.6).

import type { RecordRow } from '../data/db'

export interface DashboardFigures {
  newOrderCount: number
  todaysSalesMinorUnits: number
  unpaidTotalMinorUnits: number
}

function isCancelled(data: Record<string, unknown>): boolean {
  return data['cancelled'] === true || data['status'] === 'cancelled'
}

function totalOf(data: Record<string, unknown>): number | null {
  const t = data['total']
  return typeof t === 'number' && Number.isFinite(t) ? t : null
}

/**
 * Pure. `today` is a `YYYY-MM-DD` date string.
 * - newOrderCount: non-cancelled records whose status is `new` (REQ-8.1).
 * - todaysSalesMinorUnits: sum of `total` of non-cancelled records dated `today` (REQ-8.2).
 * - unpaidTotalMinorUnits: sum of `total` of non-cancelled records with `paid` not true,
 *   counted only for records that carry a `paid` field (REQ-8.3).
 */
export function computeDashboardFigures(records: RecordRow[], today: string): DashboardFigures {
  let newOrderCount = 0
  let todaysSalesMinorUnits = 0
  let unpaidTotalMinorUnits = 0
  for (const rec of records) {
    const data = rec.data
    if (isCancelled(data)) continue
    if (data['status'] === 'new') newOrderCount += 1
    const total = totalOf(data)
    if (total === null) continue
    if (data['date'] === today) todaysSalesMinorUnits += total
    if ('paid' in data && data['paid'] !== true) unpaidTotalMinorUnits += total
  }
  return { newOrderCount, todaysSalesMinorUnits, unpaidTotalMinorUnits }
}

/**
 * Builds a `wa.me` link with prefilled text for an unpaid entry. With a phone number the
 * recipient is in the path (digits only); without one the path has no recipient, so
 * WhatsApp opens its share menu (REQ-8.5, 8.7).
 */
export function buildReminderLink(record: RecordRow): string {
  const data = record.data
  const name = typeof data['customerName'] === 'string' ? data['customerName'].trim() : ''
  const total = totalOf(data)
  const amount = total === null ? '' : ` of ${(total / 100).toFixed(2)}`
  const text = `Hello${name ? ` ${name}` : ''}, this is a friendly reminder about your pending payment${amount}. Thank you!`
  const rawPhone = typeof data['phone'] === 'string' ? data['phone'] : ''
  const digits = rawPhone.replace(/\D/g, '')
  const path = digits.length > 0 ? digits : ''
  return `https://wa.me/${path}?text=${encodeURIComponent(text)}`
}
