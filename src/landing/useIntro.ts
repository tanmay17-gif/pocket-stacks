import { useCallback, useEffect, useState } from 'react'

/**
 * Lets a returning owner look at the landing stack again without touching the Returning_Flag or any
 * data. Opening the intro adds one history entry, so the phone or browser Back button returns to the
 * home screen instead of leaving the site.
 */
export function useIntro(): { intro: boolean; showIntro: () => void; leaveIntro: () => void } {
  const [intro, setIntro] = useState(false)

  useEffect(() => {
    const onPop = () => setIntro((window.history.state as { intro?: boolean } | null)?.intro === true)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const showIntro = useCallback(() => {
    window.history.pushState({ intro: true }, '')
    setIntro(true)
  }, [])

  const leaveIntro = useCallback(() => {
    setIntro(false)
    // Drops the entry that showIntro added, so Back does not return to the intro by itself.
    if ((window.history.state as { intro?: boolean } | null)?.intro === true) window.history.back()
  }, [])

  return { intro, showIntro, leaveIntro }
}
