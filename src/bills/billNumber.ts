import type { PocketStacksDB } from '../data/db'
import { getSetting, setSetting } from '../data/repositories/settingsRepo'

// DS-NUMBER: bill number = {PREFIX}-{NNNN}. The counter is only advanced by
// incrementBillCounter, after the bill has been stored (REQ-2.7).

const PREFIX_KEY = 'billPrefix'
const COUNTER_KEY = 'billCounter'
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const PREFIX_LENGTH = 4
// Largest multiple of the alphabet size that fits in a byte; bytes at or
// above it are rejected to avoid modulo bias.
const REJECT_AT = 256 - (256 % ALPHABET.length)

function generatePrefix(): string {
  let out = ''
  while (out.length < PREFIX_LENGTH) {
    const bytes = new Uint8Array(PREFIX_LENGTH * 2)
    crypto.getRandomValues(bytes)
    for (const b of bytes) {
      if (b >= REJECT_AT) continue
      out += ALPHABET[b % ALPHABET.length]
      if (out.length === PREFIX_LENGTH) break
    }
  }
  return out
}

/** Returns the stored device prefix, creating and storing one on first use (REQ-2.1, REQ-2.2). */
export async function getOrCreateBillPrefix(db: PocketStacksDB): Promise<string> {
  const existing = await getSetting(db, PREFIX_KEY)
  if (existing) return existing
  const prefix = generatePrefix()
  await setSetting(db, PREFIX_KEY, prefix)
  return prefix
}

/** Builds the next bill number without incrementing the counter (REQ-2.3, 2.4, 2.6, 2.7). */
export async function getNextBillNumber(
  db: PocketStacksDB,
): Promise<{ billNumber: string; counter: number }> {
  const prefix = await getOrCreateBillPrefix(db)
  const stored = await getSetting(db, COUNTER_KEY)
  const parsed = stored === undefined ? NaN : Number.parseInt(stored, 10)
  const counter = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1
  return { billNumber: `${prefix}-${String(counter).padStart(4, '0')}`, counter }
}

/** Persists counter + 1. Call only after insertBill succeeds (REQ-2.5, REQ-2.7). */
export async function incrementBillCounter(
  counter: number,
  db: PocketStacksDB,
): Promise<void> {
  await setSetting(db, COUNTER_KEY, String(counter + 1))
}
