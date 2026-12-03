import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { applyTheme, loadThemeFonts, resolveTheme } from '../theme/themes'
import './customerPage.css'

/**
 * Root of every customer-facing screen (and of the owner's Theme_Preview). Applies the resolved theme's
 * variables with style.setProperty and loads only that theme's font files. The theme id is used as a
 * registry key only; layout and header style, not the id, reach the DOM (REQ-4.8, 4.9, 4.12).
 */
export function ThemedRoot({ themeId, children }: { themeId: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const theme = resolveTheme(themeId)
  useLayoutEffect(() => {
    if (ref.current) applyTheme(ref.current, theme)
  }, [theme])
  useEffect(() => {
    void loadThemeFonts(theme)
  }, [theme])
  return (
    <div ref={ref} className="ps-root" data-layout={theme.layout} data-header={theme.headerStyle}>
      {children}
    </div>
  )
}
