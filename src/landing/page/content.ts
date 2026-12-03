/** Text and constants for the modern Landing_Page. Plain data, no React. */

export const LANDING_HEADLINE = 'One sentence. Your shop is online.'
export const LANDING_OFFLINE_MESSAGE = 'Offline: using works, AI editing paused.'
export const LANDING_AI_FAILED_MESSAGE = 'We could not build that just now. Your words are still here. Please try again.'

export const BUILD_BOX_LABEL = 'What does your business do?'
export const BUILD_BOX_PLACEHOLDER = 'I bake cakes and take orders'
export const SKIP_LINK_TEXT = 'Skip to the build box'
export const BUILD_BOX_ID = 'build-box'

/** The one place the project's GitHub address is written (REQ-1.12). */
export const GITHUB_URL = 'https://github.com/tanmay17-gif/pocket-stacks'
export const CREDITS_URL = `${GITHUB_URL}/blob/main/CREDITS.md`
export const LICENSE_NAME = 'MIT License'

/** Section heading ids. The Header moves focus to these headings (REQ-1.5). */
export const SECTION_IDS = {
  themes: 'lp-themes',
  examples: 'lp-examples',
  how: 'lp-how',
  why: 'lp-why',
  story: 'lp-story',
  privacy: 'lp-privacy',
} as const

export const EXAMPLE_CHIPS: readonly string[] = [
  'I run a café',
  'I am a tailor',
  'I own a salon',
  'I sell groceries',
]

export const HOW_STEPS: readonly { title: string; text: string }[] = [
  { title: 'Say it', text: 'Type or speak what you sell.' },
  { title: 'Check it', text: 'Add photos and prices.' },
  { title: 'Share it', text: 'Send your link on WhatsApp.' },
]

export const WHY_ITEMS: readonly { problem: string; answer: string }[] = [
  { problem: 'Orders in one inbox', answer: 'Not lost in chats.' },
  { problem: 'Unpaid bills listed', answer: 'Remind customers in one tap.' },
  { problem: 'Free, no account', answer: 'Works offline too.' },
]

/** At most 80 words. Generic wording only: the old program is never named (REQ-6.6, 6.7). */
export const STORY_TEXT =
  'In the 1980s, anyone could build a small app from a stack of cards. Pocket Stacks puts that on your phone.'

/** At most 40 words (REQ-6.8). */
export const PRIVACY_TEXT = 'Records stay on your phone. Only a published shop goes online.'
/** Stated separately from the privacy text (REQ-6.9). */
export const ALERTS_OPEN_APP_TEXT = 'Order alerts work only while the app is open.'

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

/** True when the Build_Box holds nothing but whitespace (REQ-3.7). */
export function isBuildBoxBlank(text: string): boolean {
  return text.trim() === ''
}
