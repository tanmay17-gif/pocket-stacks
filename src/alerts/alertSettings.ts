// Alert_Settings (Requirements 10.2, 10.15, 10.17): three switches in the `settings` table,
// on this device only. Everything starts off.
import type { PocketStacksDB } from '../data/db'
import { getSetting, setSetting } from '../data/repositories/settingsRepo'
import { ORDER_SOUND_SETTING } from '../storefront/ordersInbox'
import { getNotificationPermission, isNotificationSupported } from './channels/notification'
import { isVibrationSupported } from './channels/vibration'

// The sound switch shares its row with the Orders_Inbox sound switch, so there is one sound setting.
export const ALERT_SOUND_KEY = ORDER_SOUND_SETTING
export const ALERT_VIBRATION_KEY = 'alertVibration'
export const ALERT_NOTIFICATIONS_KEY = 'alertNotifications'

export interface AlertSettings {
  sound: boolean
  vibration: boolean
  notifications: boolean
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = { sound: false, vibration: false, notifications: false }

export const OPEN_APP_NOTICE =
  'Alerts work only while Pocket Stacks is open on your phone. Close the app and you will not hear about new orders.'

export const NOTIFICATION_HELP =
  'Notifications are blocked or not available here. To allow them, open your browser settings for this site and turn notifications on.'

export type AlertKey = keyof AlertSettings
const KEYS: Record<AlertKey, string> = {
  sound: ALERT_SOUND_KEY,
  vibration: ALERT_VIBRATION_KEY,
  notifications: ALERT_NOTIFICATIONS_KEY,
}

/**
 * Reads the switches. Notifications show as off unless the browser still grants permission, and a
 * stale "on" row is written back as off (Requirement 10.15). Vibration reads as off without the API.
 */
export async function loadAlertSettings(db: PocketStacksDB): Promise<AlertSettings> {
  const [sound, vibration, notifications] = await Promise.all([
    getSetting(db, KEYS.sound),
    getSetting(db, KEYS.vibration),
    getSetting(db, KEYS.notifications),
  ])
  const notificationsOn = notifications === 'on' && isNotificationSupported() && getNotificationPermission() === 'granted'
  if (notifications === 'on' && !notificationsOn) await setSetting(db, KEYS.notifications, 'off')
  return {
    sound: sound === 'on',
    vibration: vibration === 'on' && isVibrationSupported(),
    notifications: notificationsOn,
  }
}

export async function saveAlertSetting(db: PocketStacksDB, key: AlertKey, on: boolean): Promise<void> {
  await setSetting(db, KEYS[key], on ? 'on' : 'off')
}
