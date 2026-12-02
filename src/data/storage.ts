import { useEffect, useState } from 'react'
import type { PocketStacksDB } from './db'
import { getSetting, setSetting } from './repositories/settingsRepo'

// DS-PWA: persistent storage request and online status.

export const PERSIST_NOTICE_MESSAGE =
  'Your browser may clear this app\u2019s data if the device runs low on storage. Export a backup from time to time.'

/**
 * Requests persistent storage and records the outcome (REQ-7.1).
 * When denied, calls `notify` once ever with a plain-English notice (REQ-7.2).
 * Never throws; failures are logged and do not block app use.
 */
export async function requestPersistentStorage(
  db: PocketStacksDB,
  notify: (message: string) => void = (m) => console.warn(m),
): Promise<void> {
  try {
    const granted = (await navigator.storage?.persist?.()) ?? false
    await setSetting(db, 'persistentStorage', granted ? 'granted' : 'denied')
    if (!granted) {
      const shown = await getSetting(db, 'persistNoticeShown')
      if (shown === undefined) {
        notify(PERSIST_NOTICE_MESSAGE)
        await setSetting(db, 'persistNoticeShown', '1')
      }
    }
  } catch (e) {
    console.error('Could not request persistent storage:', e)
  }
}

/** Tracks `navigator.onLine` via window online/offline events (REQ-7.4, 7.5). */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() => navigator.onLine)

  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  return online
}
