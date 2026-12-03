import cafe from '../../stacks/cafe.json'
import { StackSchema, type Storefront } from '../../schema/stack'
import { resolveCanonicalThemeId, type CanonicalThemeId } from '../../storefront/theme/themes'

/** Products shown in the demo shop. Few enough to keep the section short. */
export const DEMO_PRODUCT_COUNT = 6

/**
 * The demo Storefront of the Theme_Showcase, taken from the café Starter_Stack. It holds no photo
 * and no Image_Id (REQ-5.7). The same text, Products and prices are used for every Theme (REQ-5.11).
 */
export function buildDemoStorefront(themeId: CanonicalThemeId | string = 'modern'): Storefront {
  const stack = StackSchema.parse(cafe)
  const sf = stack.storefront
  if (!sf) throw new Error('The café Starter_Stack has no storefront')
  return {
    ...sf,
    themeId: resolveCanonicalThemeId(themeId),
    whatsapp: '',
    products: sf.products.slice(0, DEMO_PRODUCT_COUNT).map(({ imageId: _imageId, ...rest }) => ({ ...rest })),
  }
}
