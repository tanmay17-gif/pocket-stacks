/**
 * The shape of a stack as the AI sees it. A product's imageId (the link to its photo) is removed, so the AI never
 * receives it and cannot copy or invent one. Records and photos are never part of a stack, so they are not here.
 */
import type { Stack } from '../schema/stack'

export function stripImageIds<T extends Pick<Stack, 'storefront'>>(stack: T): T
export function stripImageIds<T extends Pick<Stack, 'storefront'>>(stack: T | undefined): T | undefined
export function stripImageIds<T extends Pick<Stack, 'storefront'>>(stack: T | undefined): T | undefined {
  if (!stack?.storefront) return stack
  return {
    ...stack,
    storefront: {
      ...stack.storefront,
      products: stack.storefront.products.map(({ imageId: _imageId, ...rest }) => rest),
    },
  }
}
