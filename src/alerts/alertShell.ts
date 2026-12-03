// Side-effect shell of the Alert_Center: runs the Alert_Channels for orders the reducer approved
// (the ledger is already written by then, Requirement 9.9). Logs hold counts and codes only (9.14).
import { db } from '../data/db'
import { getStack } from '../data/repositories/stacksRepo'
import type { Order } from '../storefront/api/contract'
import { loadAlertSettings } from './alertSettings'
import { setAlertRaiseHandler } from './appAlerts'
import { itemCountOf, showOrderToast } from './channels/toast'
import { playOrderChime } from './channels/sound'
import { vibrateOnce } from './channels/vibration'
import { showOrderNotification } from './channels/notification'
import { requestOpenInbox } from './inboxRequest'

async function shopNameOf(shopId: string): Promise<string> {
  try {
    const row = await getStack(db, shopId)
    return row?.stack.storefront?.shopName ?? row?.name ?? 'Your shop'
  } catch {
    return 'Your shop'
  }
}

export async function runAlertChannels(shopId: string, orders: Order[]): Promise<void> {
  if (orders.length === 0) return
  const shopName = await shopNameOf(shopId)
  const settings = await loadAlertSettings(db).catch(() => ({ sound: false, vibration: false, notifications: false }))
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
  for (const order of orders) {
    if (!hidden) showOrderToast({ shopId, shopName, order })
    else if (settings.notifications) {
      showOrderNotification({
        orderId: order.orderId,
        shopName,
        itemCount: itemCountOf(order),
        onOpen: () => requestOpenInbox(shopId),
      })
    }
  }
  if (settings.sound) playOrderChime()
  if (settings.vibration) vibrateOnce()
}

/** Connects the Alert_Center to the channels. Safe to call more than once. */
export function installAlertChannels(): void {
  setAlertRaiseHandler((shopId, orders) => {
    void runAlertChannels(shopId, orders).catch(() => undefined)
  })
}
