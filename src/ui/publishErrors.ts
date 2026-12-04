import { RateLimitedError, StorefrontApiError } from '../storefront/api/storefrontClient'
import {
  NoAvailableProductsError,
  NoStorefrontError,
NotPublishedError,
} from '../storefront/publisher'

export const SHOP_LIMIT_MESSAGE = 'You can have 2 live shops. Close one to publish another.'
export const PUBLISH_RATE_LIMIT_MESSAGE =
  'Too many shops published from this network. Please try again in an hour.'
export const PUBLISH_GENERIC_MESSAGE = 'Something went wrong. Try again.'

/** What the owner reads when a publish action fails. A server error code is never shown. */
export function publishErrorMessage(e: unknown): string {
  if (e instanceof StorefrontApiError && e.code === 'shop_limit') return SHOP_LIMIT_MESSAGE
  if (e instanceof RateLimitedError) return PUBLISH_RATE_LIMIT_MESSAGE
  if (
    e instanceof NoAvailableProductsError ||
    e instanceof NoStorefrontError ||
e instanceof NotPublishedError
  ) {
    return e.message
  }
  return PUBLISH_GENERIC_MESSAGE
}
