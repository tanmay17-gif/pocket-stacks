import type { Ref } from 'react'
import { Illustration } from '../../../art/illustrations/Illustration'
import { CARD_COPY } from '../cardCopy'
import './cards.css'

export interface StaticCardProps {
  /** Attached to the heading so the stack can move focus to it after a Flip. */
  headingRef?: Ref<HTMLHeadingElement>
  headingId?: string
}

export function StoryCard({ headingRef, headingId }: StaticCardProps) {
  const copy = CARD_COPY.story
  return (
    <div className="ls-card__body ls-card__split">
      <div className="ls-card__text">
        <h2 ref={headingRef} id={headingId} tabIndex={-1} className="ls-card__heading">
          {copy.heading}
        </h2>
        {copy.lines.map((line) => (
          <p key={line} className="ls-card__line">
            {line}
          </p>
        ))}
      </div>
      <div className="ls-card__art">
        <Illustration scene="computer" />
      </div>
    </div>
  )
}
