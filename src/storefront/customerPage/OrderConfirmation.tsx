import type { Storefront } from '../../schema/stack'
import { buildOrderSummaryText, buildWhatsAppHandoffUrl, type OrderSummaryInput } from '../../share/orderSummaryText'

/**
 * "Tell the shop on WhatsApp" link and the note that the order is already placed (Requirement 12).
 * Built from the Order response and the public Storefront already in memory, so it makes no network
 * request. The link opens only when the customer taps it. Hidden when the Shop_Number has fewer than
 * 5 digits, leaving the tracking display as it was.
 */
export function OrderConfirmation({
  order,
  storefront,
}: {
  order: OrderSummaryInput
  storefront: Pick<Storefront, 'shopName' | 'whatsapp'> | null
}) {
  if (!storefront) return null
  const url = buildWhatsAppHandoffUrl(storefront.whatsapp, buildOrderSummaryText(order, storefront))
  if (!url) return null
  return (
    <div className="ps-handoff">
      <p className="ps-message">
        Your order is already placed. The WhatsApp message is an extra way to reach the shop.
      </p>
      <a className="ps-btn ps-handoff__link" href={url} target="_blank" rel="noopener noreferrer">
        Tell the shop on WhatsApp
      </a>
    </div>
  )
}
