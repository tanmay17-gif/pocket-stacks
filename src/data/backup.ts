import { z } from 'zod'
import {
  BillRowSchema,
  ImportRowSchema,
  RecordRowSchema,
  SettingRowSchema,
  StackRowSchema,
  StackVersionRowSchema,
  type PocketStacksDB,
  type BillRow,
  type ImportRow,
  type RecordRow,
  type SettingRow,
  type StackRow,
  type StackVersionRow,
} from './db'

// ── Backup file (DS-BCK, REQ-6.1, 6.2, 6.4) ──────────────────────────────────

export interface BackupFile {
  backupVersion: 1
  createdAt: string // ISO 8601
  stacks: StackRow[]
  stackVersions: StackVersionRow[]
  records: RecordRow[]
  bills: BillRow[]
  imports: ImportRow[]
  settings: SettingRow[]
}

export const BackupFileSchema: z.ZodType<BackupFile> = z.object({
  backupVersion: z.literal(1),
  createdAt: z.string(),
  stacks: z.array(StackRowSchema),
  stackVersions: z.array(StackVersionRowSchema),
  records: z.array(RecordRowSchema),
  bills: z.array(BillRowSchema),
  imports: z.array(ImportRowSchema),
  settings: z.array(SettingRowSchema),
})

// ── Export (DS-BCK, REQ-6.1, 6.2, 6.3, 6.9, 9.1) ─────────────────────────────

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Reads all six tables and downloads them as pocket-stacks-YYYY-MM-DD.json. */
export async function exportBackup(database: PocketStacksDB): Promise<void> {
  const [stacks, stackVersions, records, bills, imports, settings] = await Promise.all([
    database.stacks.toArray(),
    database.stackVersions.toArray(),
    database.records.toArray(),
    database.bills.toArray(),
    database.imports.toArray(),
    database.settings.toArray(),
  ])

  const now = new Date()
  const backup: BackupFile = {
    backupVersion: 1,
    createdAt: now.toISOString(),
    stacks,
    stackVersions,
    records,
    bills,
    imports,
    settings,
  }

  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = `pocket-stacks-${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}.json`
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  } finally {
    URL.revokeObjectURL(url)
  }
}

// ── Import (DS-BCK, REQ-6.4–6.8, 9.1, 9.2) ───────────────────────────────────

/**
 * Restores a backup file. Parses and validates before touching the DB; a
 * ZodError (or SyntaxError) is re-thrown with the DB unchanged. On success,
 * all six tables are replaced in one transaction and the page reloads.
 */
export async function importBackup(file: File, database: PocketStacksDB): Promise<void> {
  const text = await file.text()
  const parsed: unknown = JSON.parse(text)
  const backup = BackupFileSchema.parse(parsed) // throws ZodError, DB untouched

  await database.transaction(
    'rw',
    ['stacks', 'stackVersions', 'records', 'bills', 'imports', 'settings'],
    async () => {
      await Promise.all([
        database.stacks.clear(),
        database.stackVersions.clear(),
        database.records.clear(),
        database.bills.clear(),
        database.imports.clear(),
        database.settings.clear(),
      ])
      await database.stacks.bulkAdd(backup.stacks)
      await database.stackVersions.bulkAdd(backup.stackVersions)
      await database.records.bulkAdd(backup.records)
      await database.bills.bulkAdd(backup.bills)
      await database.imports.bulkAdd(backup.imports)
      await database.settings.bulkAdd(backup.settings)
    },
  )

  window.location.reload()
}
