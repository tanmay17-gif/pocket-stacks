// Slug format check for the Customer_Page (REQ-10.9). Uses the shared contract
// so the page and the server accept exactly the same slugs.
import { SlugSchema } from '../api/contract'

/** True when the slug matches the published slug format. A false result means no further request is made. */
export function isValidSlugFormat(slug: string | null | undefined): slug is string {
  return typeof slug === 'string' && SlugSchema.safeParse(slug).success
}
