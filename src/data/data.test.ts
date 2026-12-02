// In-memory IndexedDB for Dexie under Node/Vitest (no jsdom), per DS-TST.
// This import installs `indexedDB` and `IDBKeyRange` on globalThis.
import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { BackupFileSchema, type BackupFile } from './backup'
import {
  PocketStacksDB,
  type BillRow,
  type ImportRow,
  type Patch,
  type RecordRow,
  type SettingRow,
  type StackRow,
  type StackVersionRow,
} from './db'
import type { Stack } from '../schema/stack'
import { stackArbitrary } from '../engine/engine.test'

// ── dbStateArbitrary (DS-TST, REQ-8.3) ───────────────────────────────────────
// Strings come from bounded-alphabet generators, never filtered fc.string().

const idArbitrary = fc.uuid()
const nameArbitrary = fc.stringMatching(/^[A-Za-z0-9_]{1,20}$/)
const isoDateArbitrary = fc
  .date({ min: new Date('2000-01-01'), max: new Date('2100-01-01'), noInvalidDate: true })
  .map((d) => d.toISOString())

const dataArbitrary: fc.Arbitrary<Record<string, unknown>> = fc.dictionary(
  nameArbitrary,
  fc.oneof(fc.stringMatching(/^[A-Za-z0-9 ]{0,20}$/), fc.integer()),
  { maxKeys: 5 },
)

const patchArbitrary: fc.Arbitrary<Patch> = fc.oneof(
  fc.record({
    type: fc.constant('removeField' as const),
    collectionName: nameArbitrary,
    fieldName: nameArbitrary,
  }),
  fc.record({
    type: fc.constant('renameCard' as const),
    cardId: nameArbitrary,
    newTitle: nameArbitrary,
    oldTitle: nameArbitrary,
  }),
  fc.record({
    type: fc.constant('setFormula' as const),
    collectionName: nameArbitrary,
    fieldName: nameArbitrary,
    expr: nameArbitrary,
    previousExpr: nameArbitrary,
  }),
)

export const recordRowArbitrary: fc.Arbitrary<RecordRow> = fc.record({
  id: idArbitrary,
  stackId: idArbitrary,
  collectionName: nameArbitrary,
  data: dataArbitrary,
  createdAt: isoDateArbitrary,
})

export const stackVersionRowArbitrary: fc.Arbitrary<StackVersionRow> = fc.record({
  id: idArbitrary,
  stackId: idArbitrary,
  patch: patchArbitrary,
  inversePatch: patchArbitrary,
  createdAt: isoDateArbitrary,
})

export const billRowArbitrary: fc.Arbitrary<BillRow> = fc.record({
  id: idArbitrary,
  stackId: idArbitrary,
  data: dataArbitrary,
  createdAt: isoDateArbitrary,
})

export const importRowArbitrary: fc.Arbitrary<ImportRow> = fc.record({
  id: idArbitrary,
  stackId: idArbitrary,
  orderCode: nameArbitrary,
  data: dataArbitrary,
  createdAt: isoDateArbitrary,
})

export const settingRowArbitrary: fc.Arbitrary<SettingRow> = fc.record({
  key: nameArbitrary,
  value: fc.stringMatching(/^[A-Za-z0-9 ]{0,20}$/),
})

const stackRowArbitrary: fc.Arbitrary<StackRow> = fc
  .tuple(idArbitrary, isoDateArbitrary, stackArbitrary)
  .map(([id, createdAt, stack]: [string, string, Stack]) => ({
    id,
    name: stack.name,
    stack,
    createdAt,
  }))

/** Rows are keyed by primary key, so each table's keys are unique. */
export const dbStateArbitrary: fc.Arbitrary<BackupFile> = fc.record({
  backupVersion: fc.constant(1 as const),
  createdAt: isoDateArbitrary,
  stacks: fc.uniqueArray(stackRowArbitrary, { maxLength: 5, selector: (r) => r.id }),
  stackVersions: fc.uniqueArray(stackVersionRowArbitrary, { maxLength: 20, selector: (r) => r.id }),
  records: fc.uniqueArray(recordRowArbitrary, { maxLength: 50, selector: (r) => r.id }),
  bills: fc.uniqueArray(billRowArbitrary, { maxLength: 10, selector: (r) => r.id }),
  imports: fc.uniqueArray(importRowArbitrary, { maxLength: 10, selector: (r) => r.id }),
  settings: fc.uniqueArray(settingRowArbitrary, { maxLength: 10, selector: (r) => r.key }),
})

describe('dbStateArbitrary', () => {
  it('generates values that satisfy BackupFileSchema', () => {
    fc.assert(
      fc.property(dbStateArbitrary, (state) => {
        expect(() => BackupFileSchema.parse(JSON.parse(JSON.stringify(state)))).not.toThrow()
      }),
      { numRuns: 20 },
    )
  })
})

describe('fake-indexeddb setup', () => {
  it('provides an IDBFactory that Dexie can open', async () => {
    expect(typeof indexedDB.open).toBe('function')
    const testDb = new PocketStacksDB(`test-${Math.random().toString(36).slice(2)}`)
    await testDb.open()
    expect(await testDb.stacks.count()).toBe(0)
    testDb.close()
  })
})
