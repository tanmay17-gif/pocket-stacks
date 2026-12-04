import { CREDITS_URL, GITHUB_URL, LICENSE_NAME } from '../../page/content'
import { CARD_COPY, CREDITS_LINK_TEXT } from '../cardCopy'
import './cards.css'
import type { StaticCardProps } from './StoryCard'

export function CreditsCard({ headingRef, headingId }: StaticCardProps) {
  const copy = CARD_COPY.credits
  return (
    <div className="ls-card__body">
      <h2 ref={headingRef} id={headingId} tabIndex={-1} className="ls-card__heading">
        {copy.heading}
      </h2>
      {copy.lines.map((line) => (
        <p key={line} className="ls-card__line">
          {line}
        </p>
      ))}
      <ul className="ls-card__list ls-card__links">
        <li>
          <a className="ls-link" href={CREDITS_URL} target="_blank" rel="noopener noreferrer">
            {CREDITS_LINK_TEXT.credits}
          </a>
        </li>
        <li>
          <a className="ls-link" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            {CREDITS_LINK_TEXT.github}
          </a>
        </li>
        <li>
          <span className="ls-card__line">{LICENSE_NAME}</span>
        </li>
      </ul>
    </div>
  )
}
