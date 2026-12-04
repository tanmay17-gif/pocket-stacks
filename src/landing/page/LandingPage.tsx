import type { PocketStacksDB } from '../../data/db'
import type { SpeechRecognitionCtor } from '../speech'
import LandingStack from '../stack/LandingStack'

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
 * The first-visit page: the Landing_Stack of Cards. Loaded as its own chunk by `App.tsx`, so
 * returning users never download it. Makes no network request on load.
 */
export function LandingPage(props: LandingPageProps) {
  return <LandingStack {...props} />
}

export default LandingPage
