/**
 * Scrolls to a section heading and moves focus to it (REQ-1.5). The scroll uses the browser's
 * default behaviour, so the stylesheet decides between smooth and jumping (REQ-8.2).
 */
export function scrollToSection(headingId: string): void {
  const heading = document.getElementById(headingId)
  if (!heading) return
  heading.scrollIntoView()
  heading.focus({ preventScroll: true })
}
