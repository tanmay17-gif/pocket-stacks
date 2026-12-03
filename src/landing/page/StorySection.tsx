import { SECTION_IDS, STORY_TEXT } from './content'

export function StorySection() {
  return (
    <section className="lp-section lp-section--band" aria-labelledby={SECTION_IDS.story}>
      <h2 id={SECTION_IDS.story} tabIndex={-1} className="lp-h2">
        An old idea, on your phone
      </h2>
      <p className="lp-lead">{STORY_TEXT}</p>
    </section>
  )
}
