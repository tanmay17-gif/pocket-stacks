import { describe, expect, it } from 'vitest'
import { BackupFileSchema } from '../data/backup'
import { encodeQr } from '../engine/components/QrC'
import { buildPublicLink, buildWhatsAppShareUrl } from './shareLink'

describe('share link helpers', () => {
  it('builds ?s=<slug> and drops other query/hash (REQ-2.8)', () => {
    expect(buildPublicLink('https://app.example/pocket/?x=1#frag', 'tea-shop-ab12cd')).toBe(
      'https://app.example/pocket/?s=tea-shop-ab12cd',
    )
  })

  it('builds a wa.me share URL without recipient (REQ-2.9)', () => {
    const link = buildPublicLink('https://app.example/', 'tea-shop-ab12cd')
    const url = buildWhatsAppShareUrl('Tea Shop', link)
    expect(url.startsWith('https://wa.me/?text=')).toBe(true)
    expect(decodeURIComponent(url.split('text=')[1])).toContain(link)
  })

  it('the link fits in a QR code', () => {
    expect(encodeQr(buildPublicLink('https://app.example/', 'tea-shop-ab12cd'))).not.toBeNull()
  })
})

describe('backup publications (REQ-3.9, 3.10)', () => {
  const base = {
    backupVersion: 1,
    createdAt: '2024-01-01T00:00:00.000Z',
    stacks: [],
    stackVersions: [],
    records: [],
    bills: [],
    imports: [],
    settings: [],
  }
  it('accepts a backup without publications', () => {
    expect(() => BackupFileSchema.parse(base)).not.toThrow()
  })
  it('rejects malformed publications', () => {
    expect(() => BackupFileSchema.parse({ ...base, publications: [{ stackId: 'a', slug: '' }] })).toThrow()
  })
  it('accepts valid publications', () => {
    const p = { stackId: 'a', slug: 's-abcdef', ownerToken: 't', publishedAt: '2024-01-01' }
    expect(BackupFileSchema.parse({ ...base, publications: [p] }).publications).toEqual([p])
  })
})
