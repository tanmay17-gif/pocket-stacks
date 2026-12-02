import { useCallback, useState } from 'react'

export type Navigation = {
  currentCardId: string
  goto: (cardId: string) => void
  back: () => void
  canGoBack: boolean
}

/** Card history stack (DS-RND-001). */
export function useNavigation(homeCardId: string): Navigation {
  const [history, setHistory] = useState<string[]>([homeCardId])

  const goto = useCallback((cardId: string) => {
    setHistory((h) => [...h, cardId])
  }, [])

  const back = useCallback(() => {
    setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h))
  }, [])

  return {
    currentCardId: history[history.length - 1] ?? homeCardId,
    goto,
    back,
    canGoBack: history.length > 1,
  }
}
