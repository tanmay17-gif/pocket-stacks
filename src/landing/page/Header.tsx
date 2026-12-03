import { SECTION_IDS } from './content'
import { scrollToSection } from './scrollToSection'

export interface HeaderProps {
  /** "Open my apps" was tapped. The caller sets the Returning_Flag and shows the Home_Screen. */
  onOpenMyApps: () => void
}

export function Header({ onOpenMyApps }: HeaderProps) {
  const jump = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault()
    scrollToSection(id)
  }
  return (
    <header className="lp-header">
      <div className="lp-header__inner">
        <span className="lp-logo">
          <span aria-hidden="true">📇</span> POCKET STACKS
        </span>
        <nav aria-label="Page" className="lp-nav">
          <a href={`#${SECTION_IDS.how}`} className="lp-link" onClick={jump(SECTION_IDS.how)}>
            How it works
          </a>
          <a href={`#${SECTION_IDS.examples}`} className="lp-link" onClick={jump(SECTION_IDS.examples)}>
            Examples
          </a>
          <button type="button" className="lp-link lp-link--button" onClick={onOpenMyApps}>
            Open my apps
          </button>
        </nav>
      </div>
    </header>
  )
}
