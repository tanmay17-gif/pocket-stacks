/**
 * The shape of a stack as the AI sees it. Every Image_Id key (a product's imageId and the storefront's coverImageId)
 * is removed, so the AI never receives one and cannot copy or invent one. Records and photos are never part of a stack.
 */
import { IMAGE_KEYS } from '../photos/stripPhotos'
import type { Stack } from '../schema/stack'

function omitImageKeys<T extends object>(o: T): T {
  const keys: readonly string[] = IMAGE_KEYS
  return Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as T
}

export function stripImageIds<T extends Pick<Stack, 'storefront'>>(stack: T): T
export function stripImageIds<T extends Pick<Stack, 'storefront'>>(stack: T | undefined): T | undefined
export function stripImageIds<T extends Pick<Stack, 'storefront'>>(stack: T | undefined): T | undefined {
  if (!stack?.storefront) return stack
  const sf = omitImageKeys(stack.storefront)
  return { ...stack, storefront: { ...sf, products: sf.products.map((p) => omitImageKeys(p)) } }
}
