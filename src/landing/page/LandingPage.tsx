import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import './landingPage.css'
import type { PocketStacksDB } from '../../data/db'
import type { SpeechRecognitionCtor } from '../speech'
import { BUILD_BOX_ID, SKIP_LINK_TEXT } from './content'
import { Footer } from './Footer'
import { Gallery } from './Gallery'
import { Header } from './Header'
import { Hero } from './Hero'
import { HowItWorks } from './HowItWorks'
import { PhoneMockup } from './PhoneMockup'
import { PrivacySection } from './PrivacySection'
import { StorySection } from './StorySection'
import ThemeShowcase from './ThemeShowcase'
import { WhySection } from './WhySection'

export interface LandingPageProps {
  db: PocketStacksDB
  /** An app was built from the Build_Box. */
  onCreated: (stackId: string, message?: string) => void
  /** A Gallery business was opened. */
  onOpenStack: (stackId: string) => void
  /** "Open my apps" was tapped. The caller sets the Returning_Flag. */
  onOpenMyApps: () => void
  /** Test override for the online state. */
  online?: boolean
  /** Test override for speech support. null means none. */
  speech?: SpeechRecognitionCtor | null
}

/**
 * The modern, full-colour first-visit page. Section order (REQ-1.2): Header, Hero,
 * Theme_Showcase, Gallery, how it works, why, Story, privacy, footer. Loaded as its own chunk
 * by `App.tsx`, so returning users never download it (REQ-8.13). Makes no network request on load.
 */
export function LandingPage({ db, onCreated, onOpenStack, onOpenMyApps, online, speech }: LandingPageProps) {
  const skip = (e: React.MouseEvent) => {
    e.preventDefault()
    document.getElementById(BUILD_BOX_ID)?.focus()
  }
  return (
    <div className="lp">
      <a href={`#${BUILD_BOX_ID}`} className="lp-skip" onClick={skip}>
        {SKIP_LINK_TEXT}
      </a>
      <Header onOpenMyApps={onOpenMyApps} />
      <Hero db={db} onCreated={onCreated} online={online} speech={speech} visual={<PhoneMockup />} />
      <ThemeShowcase />
      <Gallery db={db} onOpenStack={onOpenStack} />
      <HowItWorks />
      <WhySection />
      <StorySection />
      <PrivacySection />
      <Footer />
    </div>
  )
}

export default LandingPage
