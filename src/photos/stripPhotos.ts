// Removes every Image_Id from a payload (REQ-10.13). Share_Links, order-form links
// and Forked_Stacks never carry photo references or photo bytes.

/** Every key that holds an Image_Id: a product's photo and the storefront cover. */
export const IMAGE_KEYS = ['imageId', 'coverImageId'] as const

const IMAGE_KEY_SET: ReadonlySet<string> = new Set(IMAGE_KEYS)

/** Returns a deep copy of `value` with every Image_Id key (`imageId`, `coverImageId`) removed. */
export function stripImageIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripImageIds(v)) as T
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (IMAGE_KEY_SET.has(k)) continue
      out[k] = stripImageIds(v)
    }
    return out as T
  }
  return value
}

/** Collects the Image_Ids a Stack references: the cover (if any) and its products' photos. */
export function referencedImageIds(stack: {
  storefront?:
    | {
        coverImageId?: string | undefined
        products?: readonly { imageId?: string | undefined }[] | undefined
      }
    | undefined
}): string[] {
  const ids: string[] = []
  const cover = stack.storefront?.coverImageId
  if (cover !== undefined) ids.push(cover)
  for (const p of stack.storefront?.products ?? []) {
    if (p.imageId !== undefined) ids.push(p.imageId)
  }
  return ids
}
