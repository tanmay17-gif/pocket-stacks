/**
 * Shared contract for the image methods of OrderStoreAdapter. Call `runImageAdapterContract` from a
 * test file with a factory that returns a fresh, empty adapter. Run against MemoryAdapter and, with a
 * mocked client, DdbAdapter.
 */
import { describe, expect, it } from 'vitest'
import type { ImageItem, OrderStoreAdapter } from './adapter'

const SLUG_A = 'shop-a-abc123'
const SLUG_B = 'shop-b-abc123'
const ID1 = 'A'.repeat(22)
const ID2 = 'B'.repeat(22)

function item(bytes: Uint8Array, mimeType = 'image/jpeg'): ImageItem {
  return { bytes, mimeType, byteSize: bytes.byteLength, createdAt: '2025-01-01T00:00:00.000Z' }
}

/** All 256 byte values, to catch text-encoding or base64 mistakes. */
export function allByteValues(): Uint8Array {
  return Uint8Array.from({ length: 256 }, (_, i) => i)
}

export function runImageAdapterContract(
  name: string,
  makeAdapter: () => OrderStoreAdapter | Promise<OrderStoreAdapter>,
): void {
  describe(`image adapter contract: ${name}`, () => {
    it('returns undefined for a missing item and counts zero', async () => {
      const a = await makeAdapter()
      expect(await a.getImageItem(SLUG_A, ID1)).toBeUndefined()
      expect(await a.countImageItems(SLUG_A)).toBe(0)
    })

    it('round-trips bytes, mime type, size and createdAt exactly', async () => {
      const a = await makeAdapter()
      const bytes = allByteValues()
      await a.putImageItem(SLUG_A, ID1, item(bytes))
      const got = await a.getImageItem(SLUG_A, ID1)
      expect(got).toBeDefined()
      expect(Array.from(got!.bytes)).toEqual(Array.from(bytes))
      expect(got!.mimeType).toBe('image/jpeg')
      expect(got!.byteSize).toBe(256)
      expect(got!.createdAt).toBe('2025-01-01T00:00:00.000Z')
    })

    it('replaces an existing item without changing the count', async () => {
      const a = await makeAdapter()
      await a.putImageItem(SLUG_A, ID1, item(Uint8Array.of(1, 2, 3)))
      await a.putImageItem(SLUG_A, ID1, item(Uint8Array.of(9, 9), 'image/webp'))
      expect(await a.countImageItems(SLUG_A)).toBe(1)
      const got = await a.getImageItem(SLUG_A, ID1)
      expect(Array.from(got!.bytes)).toEqual([9, 9])
      expect(got!.mimeType).toBe('image/webp')
    })

    it('counts and reads per shop', async () => {
      const a = await makeAdapter()
      await a.putImageItem(SLUG_A, ID1, item(Uint8Array.of(1)))
      await a.putImageItem(SLUG_A, ID2, item(Uint8Array.of(2)))
      await a.putImageItem(SLUG_B, ID1, item(Uint8Array.of(3)))
      expect(await a.countImageItems(SLUG_A)).toBe(2)
      expect(await a.countImageItems(SLUG_B)).toBe(1)
      expect(Array.from((await a.getImageItem(SLUG_B, ID1))!.bytes)).toEqual([3])
      expect(await a.getImageItem(SLUG_B, ID2)).toBeUndefined()
    })

    it('deleteImageItem removes one item and succeeds when it is missing', async () => {
      const a = await makeAdapter()
      await a.putImageItem(SLUG_A, ID1, item(Uint8Array.of(1)))
      await a.putImageItem(SLUG_A, ID2, item(Uint8Array.of(2)))
      await a.deleteImageItem(SLUG_A, ID1)
      await a.deleteImageItem(SLUG_A, ID1)
      await a.deleteImageItem(SLUG_A, 'C'.repeat(22))
      expect(await a.getImageItem(SLUG_A, ID1)).toBeUndefined()
      expect(await a.countImageItems(SLUG_A)).toBe(1)
    })

    it('deleteAllImageItems clears only the named shop and succeeds when empty', async () => {
      const a = await makeAdapter()
      await a.deleteAllImageItems(SLUG_A)
      await a.putImageItem(SLUG_A, ID1, item(Uint8Array.of(1)))
      await a.putImageItem(SLUG_A, ID2, item(Uint8Array.of(2)))
      await a.putImageItem(SLUG_B, ID1, item(Uint8Array.of(3)))
      await a.deleteAllImageItems(SLUG_A)
      await a.deleteAllImageItems(SLUG_A)
      expect(await a.countImageItems(SLUG_A)).toBe(0)
      expect(await a.countImageItems(SLUG_B)).toBe(1)
    })

    it('does not alias caller-held buffers', async () => {
      const a = await makeAdapter()
      const bytes = Uint8Array.of(1, 2, 3)
      await a.putImageItem(SLUG_A, ID1, item(bytes))
      bytes[0] = 99
      const got = await a.getImageItem(SLUG_A, ID1)
      expect(got!.bytes[0]).toBe(1)
    })
  })
}
