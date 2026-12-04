import { describe, expect, it } from 'vitest'
import {
  PayloadTooLargeError,
  RateLimitedError,
  StorefrontApiError,
} from '../storefront/api/storefrontClient'
import { NoAvailableProductsError } from '../storefront/publisher'
import {
  PUBLISH_GENERIC_MESSAGE,
  PUBLISH_RATE_LIMIT_MESSAGE,
  SHOP_LIMIT_MESSAGE,
  publishErrorMessage,
} from './publishErrors'

describe('publishErrorMessage', () => {
  it('explains a 429 and never shows the raw code', () => {
    const msg = publishErrorMessage(new RateLimitedError('rate_limited', 429, { code: 'rate_limited' }))
    expect(msg).toBe('Too many shops published from this network. Please try again in an hour.')
    expect(msg).toBe(PUBLISH_RATE_LIMIT_MESSAGE)
    expect(msg).not.toContain('rate_limited')
  })

  it('keeps the shop limit message', () => {
    expect(publishErrorMessage(new StorefrontApiError('shop_limit', 409, { code: 'shop_limit' }))).toBe(SHOP_LIMIT_MESSAGE)
  })

  it('keeps the friendly publish messages', () => {
    const e = new NoAvailableProductsError()
    expect(publishErrorMessage(e)).toBe(e.message)
  })

  it('hides every other error behind one generic line', () => {
    for (const e of [
      new StorefrontApiError('http_500', 500),
      new PayloadTooLargeError('payload_too_large', 413, { code: 'payload_too_large' }),
      new StorefrontApiError('network', 0, { code: 'network' }),
      new Error('boom'),
      'text',
      undefined,
    ]) {
      expect(publishErrorMessage(e)).toBe('Something went wrong. Try again.')
      expect(publishErrorMessage(e)).toBe(PUBLISH_GENERIC_MESSAGE)
    }
  })
})
