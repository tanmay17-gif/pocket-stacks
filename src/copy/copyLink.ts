// Pure. The address of the app's copy screen for one Published_Shop (Requirement 13.2).
// Kept free of app and database imports so the Customer_Page can use it.

/** `<app url>?copy=<slug>`. Any existing query or hash is dropped. */
export function buildCopyLink(appUrl: string, slug: string): string {
  const url = new URL(appUrl)
  url.search = ''
  url.hash = ''
  url.searchParams.set('copy', slug)
  return url.toString()
}
