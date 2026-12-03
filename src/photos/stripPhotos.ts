// Removes every Image_Id from a payload (REQ-10.13). Share_Links, order-form links
// and Forked_Stacks never carry photo references or photo bytes.

/** Returns a deep copy of `value` with every `imageId` key removed. */
export function stripImageIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripImageIds(v)) as T
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'imageId') continue
      out[k] = stripImageIds(v)
    }
    return out as T
  }
  return value
}

/** Collects the Image_Ids a Stack's products reference. */
export function referencedImageIds(stack: {
  storefront?: { products?: readonly { imageId?: string | undefined }[] } | undefined
}): string[] {
  const ids: string[] = []
  for (const p of stack.storefront?.products ?? []) {
    if (p.imageId !== undefined) ids.push(p.imageId)
  }
  return ids
}
