export type Screen = 'orderForm' | 'sharePreview' | 'stack' | 'home' | 'landing' | 'loading'

/**
 * Which screen to show. A share link or order-form link comes first (REQ-1.19), then the
 * Returning_Flag decides between the Home_Screen and the Landing_Page (REQ-1.1, 2.1).
 * `returning` is null until the flag has been read.
 */
export function chooseScreen(input: {
  linkKind: 'stack' | 'orderForm' | null
  hasCurrentStack: boolean
  returning: boolean | null
  stacksLoaded: boolean
}): Screen {
  if (input.linkKind === 'orderForm') return 'orderForm'
  if (input.linkKind === 'stack') return 'sharePreview'
  if (input.hasCurrentStack) return 'stack'
  if (input.returning === null) return 'loading'
  if (input.returning) return input.stacksLoaded ? 'home' : 'loading'
  return 'landing'
}
