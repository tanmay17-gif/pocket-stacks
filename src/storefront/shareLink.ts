// Pure helpers for the publish screen: the Public_Link and the share targets
// (REQ-2.8, 2.9).

/** Public_Link of the form `<app url>?s=<slug>` (REQ-2.8). Any existing query or hash is dropped. */
export function buildPublicLink(appUrl: string, slug: string): string {
  const url = new URL(appUrl)
  url.search = ''
  url.hash = ''
  url.searchParams.set('s', slug)
  return url.toString()
}

/** Message text that goes with the link when it is shared. */
export function buildShareText(shopName: string, link: string): string {
  return `${shopName}: order from my shop here ${link}`
}

/** `wa.me` share URL with prefilled text and no recipient (REQ-2.9). */
export function buildWhatsAppShareUrl(shopName: string, link: string): string {
  return `https://wa.me/?text=${encodeURIComponent(buildShareText(shopName, link))}`
}

export const UNPUBLISH_RESULT_MESSAGE =
  'Your shop is closed. Customers who open the link will see that the shop is closed.'
