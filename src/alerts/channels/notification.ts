// System notification channel (Requirements 10.9 to 10.16). Uses the page's Notification API only.
// No service worker push, no push subscription, no data sent to any push service.

export type NotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported'

export function isNotificationSupported(): boolean {
  return typeof Notification !== 'undefined'
}

export function getNotificationPermission(): NotifyPermission {
  return isNotificationSupported() ? Notification.permission : 'unsupported'
}

/** Asks the browser. Call it only from the owner's tap on the switch (Requirement 10.9). */
export async function requestNotificationPermission(): Promise<NotifyPermission> {
  if (!isNotificationSupported()) return 'unsupported'
  try {
    return await Notification.requestPermission()
  } catch {
    return getNotificationPermission()
  }
}

export interface OrderNotificationInput {
  orderId: string
  shopName: string
  itemCount: number
  onOpen: () => void
}

/** Pure: the body holds the shop name and the item count only (Requirement 10.11). */
export function notificationBody(shopName: string, itemCount: number): string {
  return `${shopName}: new order, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`
}

/** Shows one notification when permission is granted and the app is hidden (10.11, 10.13). */
export function showOrderNotification(input: OrderNotificationInput): boolean {
  if (getNotificationPermission() !== 'granted') return false
  if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') return false
  try {
    const n = new Notification('New order', {
      body: notificationBody(input.shopName, input.itemCount),
      tag: input.orderId, // one notification per order (Requirement 10.14)
    })
    n.onclick = () => {
      window.focus()
      input.onOpen()
      n.close()
    }
    return true
  } catch {
    return false
  }
}
