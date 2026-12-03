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
  type PublicationRow,
  type ImageRow,
} from './db'
import { MAX_PHOTO_BYTES, PHOTO_MIME_TYPES } from '../photos/constants'
import { matchesMagicBytes } from '../photos/magicBytes'
import { referencedImageIds } from '../photos/stripPhotos'
import { RETURNING_FLAG_KEY } from '../landing/returningFlag'
import { PublicationSchema } from '../storefront/publicationStore'

/** An Image_Row as stored in a Backup_File: the Photo_Blob is base64 (REQ-10.9). */
export interface BackupImage {
  id: string
  stackId: string
  mimeType: (typeof PHOTO_MIME_TYPES)[number]
  width: number
  height: number
  byteSize: number
  createdAt: string
  data: string // base64
}

export const BackupImageSchema: z.ZodType<BackupImage> = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/),
  stackId: z.string().min(1),
  mimeType: z.enum(PHOTO_MIME_TYPES),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byteSize: z.number().int().min(1).max(MAX_PHOTO_BYTES),
  createdAt: z.string(),
  data: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/),
})

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Image_Rows referenced by the given stacks, with blobs encoded as base64 (REQ-10.9). */
export async function collectBackupImages(
  database: PocketStacksDB,
  stacks: StackRow[],
): Promise<BackupImage[]> {
  const ids = [...new Set(stacks.flatMap((s) => referencedImageIds(s.stack)))]
  const rows = (await database.images.bulkGet(ids)).filter(
    (r): r is ImageRow => r !== undefined,
  )
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      stackId: r.stackId,
      mimeType: r.mimeType as BackupImage['mimeType'],
      width: r.width,
      height: r.height,
      byteSize: r.byteSize,
      createdAt: r.createdAt,
      data: bytesToBase64(new Uint8Array(await r.blob.arrayBuffer())),
    })),
  )
}

/**
 * Decodes and checks every backup image (size, magic bytes) before any DB write.
 * Throws when any row fails, so the whole file is rejected (REQ-10.10).
 */
export function decodeBackupImages(images: BackupImage[]): ImageRow[] {
  return images.map((img) => {
    let bytes: Uint8Array
    try {
      bytes = base64ToBytes(img.data)
    } catch {
      throw new Error(`Backup photo ${img.id} is not valid base64`)
    }
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) {
      throw new Error(`Backup photo ${img.id} is larger than ${MAX_PHOTO_BYTES} bytes`)
    }
    if (!matchesMagicBytes(bytes, img.mimeType)) {
      throw new Error(`Backup photo ${img.id} does not match its type ${img.mimeType}`)
    }
    return {
      id: img.id,
      stackId: img.stackId,
      blob: new Blob([bytes as BlobPart], { type: img.mimeType }),
      mimeType: img.mimeType,
      width: img.width,
      height: img.height,
      byteSize: bytes.length,
      createdAt: img.createdAt,
    }
  })
}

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
  /** Slug + Owner_Token rows. Present only when the owner confirmed the warning (REQ-3.8, 3.9). */
  publications?: PublicationRow[]
  /** Image_Rows referenced by the included stacks. Absent in backups made before photos (REQ-10.11). */
  images?: BackupImage[]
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
  publications: z.array(PublicationSchema).optional(), // REQ-3.10
  images: z.array(BackupImageSchema).optional(), // REQ-10.9, 10.11
})

// ── Export (DS-BCK, REQ-6.1, 6.2, 6.3, 6.9, 9.1) ─────────────────────────────

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export interface ExportBackupOptions {
  /**
   * Include publications (slug + Owner_Token). Set true only after the owner confirmed
   * that anyone holding the file can manage the storefront (REQ-3.8, 3.9).
   */
  includeOwnerTokens?: boolean
}

/** True when this device holds at least one Owner_Token, so the backup warning applies. */
export async function hasOwnerTokens(database: PocketStacksDB): Promise<boolean> {
  return (await database.publications.count()) > 0
}

/** Reads all six tables and downloads them as pocket-stacks-YYYY-MM-DD.json. */
export async function exportBackup(
  database: PocketStacksDB,
  options: ExportBackupOptions = {},
): Promise<void> {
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
  const images = await collectBackupImages(database, stacks)
  if (images.length > 0) backup.images = images
  if (options.includeOwnerTokens === true) {
    backup.publications = await database.publications.toArray()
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
  const imageRows = decodeBackupImages(backup.images ?? []) // throws, DB untouched (REQ-10.10)

  await database.transaction(
    'rw',
    ['stacks', 'stackVersions', 'records', 'bills', 'imports', 'settings', 'publications', 'images'],
    async () => {
      await Promise.all([
        database.stacks.clear(),
        database.stackVersions.clear(),
        database.records.clear(),
        database.bills.clear(),
        database.imports.clear(),
        database.settings.clear(),
        database.images.clear(),
      ])
      await database.stacks.bulkAdd(backup.stacks)
      await database.stackVersions.bulkAdd(backup.stackVersions)
      await database.records.bulkAdd(backup.records)
      await database.bills.bulkAdd(backup.bills)
      await database.imports.bulkAdd(backup.imports)
      await database.settings.bulkAdd(backup.settings)
      // Restored data is used data, so the Returning_Flag must be present (REQ-2.2, 2.6).
      if (!backup.settings.some((s) => s.key === RETURNING_FLAG_KEY)) {
        await database.settings.put({ key: RETURNING_FLAG_KEY, value: new Date().toISOString() })
      }
      await database.images.bulkAdd(imageRows)
      // Validated publications replace the stored ones (REQ-3.10). A backup without them
      // keeps this device's tokens, but only for stacks that still exist.
      if (backup.publications) {
        await database.publications.clear()
        await database.publications.bulkAdd(backup.publications)
      } else {
        const keep = new Set(backup.stacks.map((s) => s.id))
        const stale = (await database.publications.toArray())
          .filter((p) => !keep.has(p.stackId))
          .map((p) => p.stackId)
        await database.publications.bulkDelete(stale)
      }
    },
  )

  window.location.reload()
}
