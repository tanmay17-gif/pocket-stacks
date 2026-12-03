import { CREDITS_URL, GITHUB_URL, LICENSE_NAME } from './content'

export function Footer() {
  return (
    <footer className="lp-footer" aria-label="Site footer">
      <div className="lp-footer__inner">
        <span className="lp-logo">POCKET STACKS</span>
        <ul className="lp-footer__links">
          <li>
            <a className="lp-link lp-link--footer" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          </li>
          <li>
            <a className="lp-link lp-link--footer" href={CREDITS_URL} target="_blank" rel="noopener noreferrer">
              Credits
            </a>
          </li>
          <li>
            <span className="lp-footer__text">{LICENSE_NAME}</span>
          </li>
        </ul>
      </div>
    </footer>
  )
}
