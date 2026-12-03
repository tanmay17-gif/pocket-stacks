// Unit and render tests for order alerts (task 5.2).
// Requirements: 9.3, 9.4, 9.7, 9.8, 9.14, 10.2, 10.3, 10.6, 10.8, 10.10, 10.11, 10.13, 10.14, 10.15, 10.16, 16.7
import 'fake-indexeddb/auto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB, db as appDb } from '../data/db'
import { setSetting } from '../data/repositories/settingsRepo'
import type { Order } from '../storefront/api/contract'
import { AlertSettingsPanel } from './AlertSettingsPanel'
import { titleForBadge } from './AlertBadge'
import { createAlertCenter } from './alertCenter'
import {
  ALERT_NOTIFICATIONS_KEY,
  ALERT_SOUND_KEY,
  ALERT_VIBRATION_KEY,
  DEFAULT_ALERT_SETTINGS,
  OPEN_APP_NOTICE,
  loadAlertSettings,
} from './alertSettings'
import { runAlertChannels } from './alertShell'
import { notificationBody, requestNotificationPermission, showOrderNotification } from './channels/notification'
import { SOUND_MIN_GAP_MS, playOrderChime, resetSoundForTests, soundAllowed } from './channels/sound'
import {
  TOAST_MAX,
  TOAST_MS,
  clearToasts,
  getToasts,
  itemCountOf,
  showInfoToast,
  showOrderToast,
} from './channels/toast'
import { VIBRATION_MS, isVibrationSupported, vibrateOnce } from './channels/vibration'

const order = (id: string, extra: Partial<Order> = {}): Order =>
  ({
    orderId: id,
    slug: 'shop-slug',
    status: 'new',
    customerName: 'Alice Wonderland',
    phone: '+15551234567',
    address: '12 Rabbit Hole Lane',
    note: 'ring twice please',
    lines: [
      { name: 'Tea', quantity: 2, unitPriceMinorUnits: 300 },
      { name: 'Cake', quantity: 1, unitPriceMinorUnits: 450 },
    ],
    totalMinorUnits: 1050,
    currency: 'USD',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...extra,
  }) as unknown as Order

const PRIVATE = ['Alice', 'Wonderland', '5551234567', 'Rabbit Hole', 'ring twice']
const expectNoPrivate = (text: string) => {
  for (const p of PRIVATE) expect(text).not.toContain(p)
}

let dbCounter = 0
const freshDb = () => new PocketStacksDB(`alerts-test-${dbCounter++}`)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  clearToasts()
  resetSoundForTests()
})

function stubNotification(permission: 'granted' | 'denied' | 'default', requested: 'granted' | 'denied' = 'granted') {
  const created: Array<{ title: string; options: { body: string; tag: string } }> = []
  const instances: Array<{ onclick: (() => void) | null }> = []
  const requestPermission = vi.fn(async () => requested)
  class FakeNotification {
    static permission = permission
    static requestPermission = requestPermission
    onclick: (() => void) | null = null
    close = vi.fn()
    constructor(title: string, options: { body: string; tag: string }) {
      created.push({ title, options })
      instances.push(this)
    }
  }
  vi.stubGlobal('Notification', FakeNotification)
  return { created, instances, requestPermission }
}

describe('alert settings defaults and permission state', () => {
  it('has every switch off by default (10.2)', async () => {
    expect(DEFAULT_ALERT_SETTINGS).toEqual({ sound: false, vibration: false, notifications: false })
    const db = freshDb()
    expect(await loadAlertSettings(db)).toEqual(DEFAULT_ALERT_SETTINGS)
    db.close()
  })

  it('uses the exact Open_App_Notice text (10.3)', () => {
    expect(OPEN_APP_NOTICE).toBe(
      'Alerts work only while Pocket Stacks is open on your phone. Close the app and you will not hear about new orders.',
    )
    const html = renderToStaticMarkup(createElement(AlertSettingsPanel, { db: freshDb(), onClose: () => {} }))
    expect(html).toContain(OPEN_APP_NOTICE)
    expect(html).toContain('role="dialog"')
    expect(html).not.toContain('aria-checked="true"')
  })

  it('hides the vibration option without the API and reads it as off (10.8)', async () => {
    vi.stubGlobal('navigator', {})
    expect(isVibrationSupported()).toBe(false)
    expect(vibrateOnce()).toBe(false)
    const db = freshDb()
    await setSetting(db, ALERT_VIBRATION_KEY, 'on')
    expect((await loadAlertSettings(db)).vibration).toBe(false)
    expect(readFileSync(join(__dirname, 'AlertSettingsPanel.tsx'), 'utf8')).toMatch(
      /vibrationAvailable\s*&&\s*<Switch label="Vibration"/,
    )
    db.close()
  })

  it('vibrates once for at most 400 ms when the API exists (10.7)', () => {
    const vibrate = vi.fn(() => true)
    vi.stubGlobal('navigator', { vibrate })
    expect(vibrateOnce()).toBe(true)
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(VIBRATION_MS).toBeLessThanOrEqual(400)
  })

  it('keeps the switch off with no Notification API (10.10)', async () => {
    vi.stubGlobal('Notification', undefined)
    expect(await requestNotificationPermission()).toBe('unsupported')
    const db = freshDb()
    await setSetting(db, ALERT_NOTIFICATIONS_KEY, 'on')
    expect((await loadAlertSettings(db)).notifications).toBe(false)
    db.close()
  })

  it('keeps the switch off after a denied request (10.10)', async () => {
    const { requestPermission } = stubNotification('default', 'denied')
    expect(await requestNotificationPermission()).toBe('denied')
    expect(requestPermission).toHaveBeenCalledTimes(1)
    const db = freshDb()
    expect((await loadAlertSettings(db)).notifications).toBe(false)
    db.close()
  })

  it('shows the switch off after permission is revoked and writes the row back as off (10.15)', async () => {
    stubNotification('granted')
    const db = freshDb()
    await setSetting(db, ALERT_NOTIFICATIONS_KEY, 'on')
    expect((await loadAlertSettings(db)).notifications).toBe(true)
    vi.stubGlobal('Notification', Object.assign(class {}, { permission: 'denied', requestPermission: vi.fn() }))
    expect((await loadAlertSettings(db)).notifications).toBe(false)
    expect((await db.settings.get(ALERT_NOTIFICATIONS_KEY))?.value).toBe('off')
    db.close()
  })

  it('never asks for permission on render or load, only from the tap handler (10.9)', async () => {
    const { requestPermission } = stubNotification('default')
    const db = freshDb()
    renderToStaticMarkup(createElement(AlertSettingsPanel, { db, onClose: () => {} }))
    await loadAlertSettings(db)
    expect(requestPermission).not.toHaveBeenCalled()
    // The only caller of the permission request in the alerts folder is the panel's tap handler.
    const callers = readdirSync(__dirname, { recursive: true })
      .map(String)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
      .filter((f) => /requestNotificationPermission\(|\.requestPermission\(/.test(readFileSync(join(__dirname, f), 'utf8')))
      .sort()
    expect(callers).toEqual([join('channels', 'notification.ts'), 'AlertSettingsPanel.tsx'].sort())
    const panel = readFileSync(join(__dirname, 'AlertSettingsPanel.tsx'), 'utf8')
    const calls = panel.match(/requestNotificationPermission\(\)/g) ?? []
    expect(calls).toHaveLength(1)
    expect(panel.indexOf('requestNotificationPermission()')).toBeGreaterThan(panel.indexOf('const onNotifications'))
    db.close()
  })
})

describe('system notification channel', () => {
  const visibility = (state: 'visible' | 'hidden') => vi.stubGlobal('document', { visibilityState: state })

  it('shows nothing while the app is visible (10.13)', () => {
    const { created } = stubNotification('granted')
    visibility('visible')
    expect(showOrderNotification({ orderId: 'o1', shopName: 'Cafe', itemCount: 2, onOpen: () => {} })).toBe(false)
    expect(created).toHaveLength(0)
  })

  it('shows nothing without granted permission (10.13)', () => {
    const { created } = stubNotification('default')
    visibility('hidden')
    expect(showOrderNotification({ orderId: 'o1', shopName: 'Cafe', itemCount: 2, onOpen: () => {} })).toBe(false)
    expect(created).toHaveLength(0)
  })

  it('shows one notification with the Order_Id as tag and only shop name plus count (10.11, 10.14)', () => {
    const { created } = stubNotification('granted')
    visibility('hidden')
    expect(showOrderNotification({ orderId: 'order-77', shopName: 'Cafe', itemCount: 3, onOpen: () => {} })).toBe(true)
    expect(created).toHaveLength(1)
    expect(created[0]!.options.tag).toBe('order-77')
    expect(created[0]!.options.body).toBe('Cafe: new order, 3 items')
    expect(notificationBody('Cafe', 1)).toBe('Cafe: new order, 1 item')
  })

  it('taps focus the window and open the inbox (10.12)', () => {
    const { instances } = stubNotification('granted')
    visibility('hidden')
    const focus = vi.fn()
    vi.stubGlobal('window', { focus })
    const onOpen = vi.fn()
    showOrderNotification({ orderId: 'o', shopName: 'S', itemCount: 1, onOpen })
    instances[0]?.onclick?.()
    expect(focus).toHaveBeenCalled()
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('end to end: the shell sends a Toast while visible and a notification without customer data while hidden', async () => {
    const { created } = stubNotification('granted')
    await setSetting(appDb, ALERT_NOTIFICATIONS_KEY, 'on')
    visibility('visible')
    await runAlertChannels('shop-x', [order('o-visible')])
    expect(created).toHaveLength(0)
    expect(getToasts()).toHaveLength(1)
    clearToasts()

    visibility('hidden')
    await runAlertChannels('shop-x', [order('o-hidden')])
    expect(created).toHaveLength(1)
    expect(created[0]!.options.tag).toBe('o-hidden')
    expectNoPrivate(JSON.stringify(created))
    expect(getToasts()).toHaveLength(0)
    await appDb.settings.clear()
  })
})

describe('sound channel', () => {
  it('allows one sound per 2 s (10.6)', () => {
    expect(SOUND_MIN_GAP_MS).toBe(2_000)
    expect(soundAllowed(0, 1_999)).toBe(false)
    expect(soundAllowed(0, 2_000)).toBe(true)
  })

  it('plays once, skips within 2 s, plays again after 2 s', () => {
    class FakeCtx {
      destination = {}
      resume = vi.fn(async () => undefined)
      decodeAudioData = vi.fn(async () => ({}))
      createBufferSource = vi.fn(() => ({ connect: vi.fn(), start: vi.fn(), buffer: null }))
    }
    vi.stubGlobal('AudioContext', FakeCtx)
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(1) })))
    expect(playOrderChime({ now: 10_000 })).toBe(true)
    expect(playOrderChime({ now: 11_000 })).toBe(false)
    expect(playOrderChime({ now: 12_000 })).toBe(true)
  })

  it('does nothing and does not throw without Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(playOrderChime({ now: 1 })).toBe(false)
  })
})

describe('toast channel', () => {
  it('uses an 8 s timeout that the view holds back while focused (9.7)', () => {
    expect(TOAST_MS).toBe(8_000)
    const src = readFileSync(join(__dirname, 'OrderAlertToast.tsx'), 'utf8')
    expect(src).toContain('role="status"')
    expect(src).toMatch(/if \(focused\) return\s+const t = setTimeout\(\(\) => dismissToast\(toast\.id\), TOAST_MS\)/)
    expect(src).toContain('onFocus={() => setFocused(true)}')
    expect(src).toMatch(/\[toast\.id, toast\.version, focused\]/)
  })

  it('shows shop name, customer name, item count and total', () => {
    showOrderToast({ shopId: 's', shopName: 'Cafe', order: order('o1') })
    const [t] = getToasts()
    expect(t!.text).toContain('Cafe')
    expect(t!.text).toContain('Alice Wonderland')
    expect(t!.text).toContain('3 items')
    expect(t!.text).toContain('10.50')
    expect(t!.shopId).toBe('s')
    expect(itemCountOf(order('x'))).toBe(3)
  })

  it('stacks at most three and merges further orders into a count (9.8)', () => {
    for (let i = 1; i <= TOAST_MAX; i++) showOrderToast({ shopId: 's', shopName: 'Cafe', order: order(`o${i}`) })
    expect(getToasts()).toHaveLength(3)
    expect(getToasts().every((t) => t.kind === 'order')).toBe(true)

    showOrderToast({ shopId: 's', shopName: 'Cafe', order: order('o4') })
    expect(getToasts()).toHaveLength(3)
    expect(getToasts()[2]!.kind).toBe('merged')
    expect(getToasts()[2]!.text).toMatch(/^2 new orders/)
    const v = getToasts()[2]!.version

    showOrderToast({ shopId: 's', shopName: 'Cafe', order: order('o5') })
    expect(getToasts()).toHaveLength(3)
    expect(getToasts()[2]!.text).toMatch(/^3 new orders/)
    expect(getToasts()[2]!.version).toBeGreaterThan(v) // restarts the 8 s timer
  })

  it('keeps info toasts within the three-toast limit', () => {
    for (let i = 0; i < 5; i++) showInfoToast(`msg ${i}`)
    expect(getToasts()).toHaveLength(3)
    expect(getToasts()[2]!.text).toBe('msg 4')
  })
})

describe('title count', () => {
  it('sets `(n) Pocket Stacks` above zero and restores `Pocket Stacks` at zero (9.3, 9.4)', () => {
    expect(titleForBadge(3)).toBe('(3) Pocket Stacks')
    expect(titleForBadge(1)).toBe('(1) Pocket Stacks')
    expect(titleForBadge(0)).toBe('Pocket Stacks')
  })
})

describe('logs hold only counts and codes (9.14)', () => {
  it('logs no customer data on raise or channel failure', async () => {
    const db = freshDb()
    const logs: string[] = []
    const center = createAlertCenter({
      db,
      raise: () => {
        throw new Error('boom for Alice Wonderland +15551234567')
      },
      log: (m) => logs.push(m),
    })
    await center.handleOrders('s1', [])
    await center.handleOrders('s1', [order('o1'), order('o2')])
    expect(logs.length).toBeGreaterThan(0)
    expect(logs).toContain('alerts raised: 2')
    expect(logs).toContain('alert channel failed: Error')
    for (const l of logs) expectNoPrivate(l)
    db.close()
  })

  it('the alerts sources write no console output with order data', () => {
    for (const f of ['alertCenter.ts', 'alertShell.ts', 'channels/toast.ts', 'channels/notification.ts']) {
      expect(readFileSync(join(__dirname, f), 'utf8')).not.toMatch(/console\.(log|info|warn|error|debug)/)
    }
  })
})

describe('no push subscription', () => {
  it('never registers a service worker or push subscription in the alerts code (10.16)', () => {
    const files = readdirSync(__dirname, { recursive: true })
      .map(String)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
    expect(files.length).toBeGreaterThan(5)
    for (const f of files) {
      const src = readFileSync(join(__dirname, f), 'utf8')
      expect(src, f).not.toMatch(/pushManager|PushSubscription|serviceWorker|userVisibleOnly|applicationServerKey/)
    }
  })

  it('keeps the settings in the settings table only (10.17)', async () => {
    const db = freshDb()
    await setSetting(db, ALERT_SOUND_KEY, 'on')
    expect((await loadAlertSettings(db)).sound).toBe(true)
    db.close()
  })
})

beforeEach(() => {
  clearToasts()
  resetSoundForTests()
})
