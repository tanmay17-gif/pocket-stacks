import { useEffect, useState } from 'react'
import type { PocketStacksDB } from '../data/db'
import {
  DEFAULT_ALERT_SETTINGS,
  NOTIFICATION_HELP,
  OPEN_APP_NOTICE,
  loadAlertSettings,
  saveAlertSetting,
  type AlertKey,
  type AlertSettings,
} from './alertSettings'
import { requestNotificationPermission } from './channels/notification'
import { playOrderChime } from './channels/sound'
import { showInfoToast } from './channels/toast'
import { isVibrationSupported, vibrateOnce } from './channels/vibration'

const panel: React.CSSProperties = {
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 0,
  top: 0,
  zIndex: 50,
  background: '#fff',
  overflowY: 'auto',
  padding: 12,
}

function Switch({
  label,
  on,
  onChange,
}: {
  label: string
  on: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="retro-btn font-body"
      onClick={() => onChange(!on)}
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        width: '100%',
        minHeight: 44,
        padding: '0 12px',
        textAlign: 'left',
        background: on ? '#000' : '#fff',
        color: on ? '#fff' : '#000',
      }}
    >
      <span>{label}</span>
      <span>{on ? 'On' : 'Off'}</span>
    </button>
  )
}

/** "Order alerts" panel (Requirements 10.1 to 10.5, 10.8 to 10.10, 10.15, 10.18). */
export function AlertSettingsPanel({ db, onClose }: { db: PocketStacksDB; onClose: () => void }) {
  const [settings, setSettings] = useState<AlertSettings>(DEFAULT_ALERT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [help, setHelp] = useState(false)
  const vibrationAvailable = isVibrationSupported()

  useEffect(() => {
    let live = true
    void loadAlertSettings(db)
      .then((s) => {
        if (live) setSettings(s)
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLoaded(true)
      })
    return () => {
      live = false
    }
  }, [db])

  const commit = (key: AlertKey, on: boolean) => {
    setSettings((s) => ({ ...s, [key]: on }))
    void saveAlertSetting(db, key, on).catch(() => undefined)
  }

  const confirm = (what: string) => showInfoToast(`${what} is on. ${OPEN_APP_NOTICE}`)

  const onSound = (on: boolean) => {
    commit('sound', on)
    if (on) {
      playOrderChime({ force: true }) // preview, inside the tap, which also unlocks audio
      confirm('Sound')
    }
  }

  const onVibration = (on: boolean) => {
    commit('vibration', on)
    if (on) {
      vibrateOnce()
      confirm('Vibration')
    }
  }

  const onNotifications = (on: boolean) => {
    if (!on) {
      setHelp(false)
      commit('notifications', false)
      return
    }
    // Permission is requested here, in response to this tap and nowhere else (Requirement 10.9).
    void requestNotificationPermission().then((p) => {
      if (p === 'granted') {
        setHelp(false)
        commit('notifications', true)
        confirm('System notifications')
      } else {
        setHelp(true)
        commit('notifications', false)
      }
    })
  }

  return (
    <section role="dialog" aria-label="Order alerts" style={panel}>
      <div className="retro-card" style={{ background: '#fff', border: '2px solid #000', boxShadow: '3px 3px 0 #000', padding: 12 }}>
        <h2 className="font-pixel" style={{ margin: '0 0 8px', fontSize: '1.1rem' }}>ORDER ALERTS</h2>
        <p className="font-body" style={{ margin: '0 0 12px' }}>{OPEN_APP_NOTICE}</p>
        {loaded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Switch label="Sound" on={settings.sound} onChange={onSound} />
            {vibrationAvailable && <Switch label="Vibration" on={settings.vibration} onChange={onVibration} />}
            <Switch label="System notifications" on={settings.notifications} onChange={onNotifications} />
            {help && !settings.notifications && (
              <p role="status" className="font-body" style={{ margin: 0 }}>{NOTIFICATION_HELP}</p>
            )}
          </div>
        )}
        <button
          type="button"
          className="retro-btn"
          style={{ minHeight: 44, minWidth: 44, marginTop: 12 }}
          onClick={onClose}
        >
          CLOSE
        </button>
      </div>
    </section>
  )
}
