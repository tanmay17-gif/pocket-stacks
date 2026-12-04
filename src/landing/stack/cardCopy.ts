/**
 * Card_Copy: the words on each Landing_Stack Card (REQ-2.1). Plain data, no React.
 * Form labels, button text and Demo_Shop content are not Card_Copy.
 * The story names no product or maker: only "1980s personal card software" (REQ-2.8, 8.10).
 */

export const MAX_CARD_WORDS = 25

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

export interface CardCopyEntry {
  heading: string
  /** Body lines, each rendered as its own paragraph or list item. */
  lines: readonly string[]
}

export const CARD_COPY = {
  buildBox: {
    heading: 'Build your shop',
    lines: ['Say what you sell. Get an app.'],
  },
  sayDemo: {
    heading: 'Say it, see it',
    lines: ['A sentence turns into shop cards.'],
  },
  themeDemo: {
    heading: 'Pick a look',
    lines: ['Five themes. Same shop.'],
  },
  gallery: {
    heading: 'Start from a sample',
    lines: ['Open one in a tap.'],
  },
  story: {
    heading: 'An old idea',
    lines: [
      '1980s personal card software let ordinary people build small apps from stacks of cards. Pocket Stacks brings that to your phone.',
    ],
  },
  privacy: {
    heading: 'Privacy',
    lines: [
      'Records stay on your phone.',
      'Only a published shop goes online.',
      'No account needed.',
      'Order alerts work only while the app is open.',
    ],
  },
  credits: {
    heading: 'Credits',
    lines: ['Open source. Made with care.'],
  },
} as const satisfies Record<string, CardCopyEntry>

export type CardCopyKey = keyof typeof CARD_COPY

/** Link texts on the credits card; counted with the copy so the limit holds. */
export const CREDITS_LINK_TEXT = {
  credits: 'CREDITS.md',
  github: 'GitHub',
} as const

/** Words on one Card: heading plus every body line. */
export function cardWordCount(key: CardCopyKey): number {
  const entry: CardCopyEntry = CARD_COPY[key]
  const extra =
    key === 'credits' ? Object.values(CREDITS_LINK_TEXT).reduce((n, t) => n + countWords(t), 0) : 0
  return countWords(entry.heading) + entry.lines.reduce((n, l) => n + countWords(l), 0) + extra
}
