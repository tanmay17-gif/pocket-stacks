import { Illustration } from '../../../art/illustrations/Illustration'
import { CARD_COPY } from '../cardCopy'
import './cards.css'
import type { StaticCardProps } from './StoryCard'

export function PrivacyCard({ headingRef, headingId }: StaticCardProps) {
  const copy = CARD_COPY.privacy
  return (
    <div className="ls-card__body ls-card__split">
      <div className="ls-card__text">
        <h2 ref={headingRef} id={headingId} tabIndex={-1} className="ls-card__heading">
          {copy.heading}
        </h2>
        <ul className="ls-card__list">
          {copy.lines.map((line) => (
            <li key={line} className="ls-card__line">
              {line}
            </li>
          ))}
        </ul>
      </div>
      <div className="ls-card__art">
        <Illustration scene="phone" />
      </div>
    </div>
  )
}
