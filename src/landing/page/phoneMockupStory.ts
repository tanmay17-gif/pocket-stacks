/**
 * The Phone_Mockup_Story: four scenes in a fixed order (REQ-4.2). Plain data and one pure helper,
 * no React, so the order, the loop pause and the text are easy to test. All text is original and
 * generic: no real person, phone number or business name (REQ-4.3).
 */

export type SceneName = 'typing' | 'cards' | 'shop' | 'order'

/** The scenes in the order they play. */
export const SCENE_ORDER: readonly SceneName[] = ['typing', 'cards', 'shop', 'order']

export const MOCKUP_SENTENCE = 'I bake bread and cakes. I want a menu and a shop for orders.'
export const MOCKUP_WORDS: readonly string[] = MOCKUP_SENTENCE.split(' ')

export const MOCKUP_CARDS: readonly { emoji: string; label: string }[] = [
  { emoji: '📋', label: 'Menu' },
  { emoji: '🧾', label: 'Orders' },
  { emoji: '📒', label: 'Sales' },
]

export const MOCKUP_SHOP_NAME = 'Your Shop'
export const MOCKUP_SHOP_ITEMS: readonly { emoji: string; name: string }[] = [
  { emoji: '🍞', name: 'Bread' },
  { emoji: '🎂', name: 'Cake' },
  { emoji: '🥐', name: 'Pastry' },
]

export const MOCKUP_ORDER_TEXT = 'New order'
export const MOCKUP_BADGE = '1'

/** One sentence that describes the four scenes for assistive technology (REQ-4.8). */
export const MOCKUP_ARIA_LABEL =
  'Animation of a phone: a sentence is typed, it turns into cards, the cards become a shop, and an order arrives with a badge.'

/** The pause between two loops. The spec asks for at least 2 seconds (REQ-4.4). */
export const LOOP_PAUSE_MS = 2500
export const WORD_MS = 220
export const SCENE_HOLD_MS = 1800
export const TYPING_END_HOLD_MS = 700

export interface StoryStep {
  scene: SceneName
  /** How many words of the sentence are shown. */
  words: number
  /** How long this step lasts before the next one starts. */
  durationMs: number
  /** True only for the last step, which holds the finished scene before the loop restarts. */
  isPause?: boolean
}

function buildSteps(): StoryStep[] {
  const steps: StoryStep[] = [{ scene: 'typing', words: 0, durationMs: 500 }]
  MOCKUP_WORDS.forEach((_, i) => steps.push({ scene: 'typing', words: i + 1, durationMs: WORD_MS }))
  steps[steps.length - 1] = { ...steps[steps.length - 1], durationMs: TYPING_END_HOLD_MS }
  const all = MOCKUP_WORDS.length
  steps.push({ scene: 'cards', words: all, durationMs: SCENE_HOLD_MS })
  steps.push({ scene: 'shop', words: all, durationMs: SCENE_HOLD_MS })
  steps.push({ scene: 'order', words: all, durationMs: SCENE_HOLD_MS })
  steps.push({ scene: 'order', words: all, durationMs: LOOP_PAUSE_MS, isPause: true })
  return steps
}

export const STORY_STEPS: readonly StoryStep[] = buildSteps()

/** The index of the step after `index`, wrapping to the first step when a loop ends. */
export function nextStepIndex(index: number): number {
  return (index + 1) % STORY_STEPS.length
}

/** The scene that a step belongs to, as a number from 0 to 3. */
export function sceneNumber(scene: SceneName): number {
  return SCENE_ORDER.indexOf(scene)
}
