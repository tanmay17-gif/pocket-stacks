import { liveQuery } from 'dexie'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db } from './data/db'
import type { StackRow } from './data/db'
import { startAppAlerts } from './alerts/appAlerts'
import { installAlertChannels } from './alerts/alertShell'
import { AlertBadge, useAlertTitle } from './alerts/AlertBadge'
import { AlertSettingsPanel } from './alerts/AlertSettingsPanel'
import { onOpenInboxRequest } from './alerts/inboxRequest'
import { OrderAlertToasts } from './alerts/OrderAlertToast'
import { exportBackup, hasOwnerTokens, importBackup } from './data/backup'
import { getStack, listStacks } from './data/repositories/stacksRepo'
import { PERSIST_NOTICE_MESSAGE, requestPersistentStorage } from './data/storage'
import { useStackData } from './data/useStackData'
import { StackRenderer } from './engine/StackRenderer'
import { RuntimeContext, type Runtime } from './engine/runtime'
import { seedStarters } from './data/seed'
import { ensureReturningFlag, setReturningFlag } from './landing/returningFlag'
import { chooseScreen } from './landing/routing'
import { useIntro } from './landing/useIntro'
import type { Component, Stack } from './schema/stack'
import { detectAndDecodeFragment, type LinkDecodeResult } from './share/linkHandler'
import { isValidSlugFormat } from './storefront/customerPage/slug'
import { sendOrder } from './share/orderForm'
import { buildOrderFormUrl } from './share/orderForm'
import { shareStack } from './share/stackShare'
import { BottomBar } from './ui/BottomBar'
import { ChatEditor } from './ui/ChatEditor'
import { EditSheet } from './ui/EditSheet'
import { CopyLinkScreen, PRIVATE_COPY_MESSAGE } from './ui/CopyLinkScreen'
import { FamilyLine } from './ui/FamilyLine'
import { HomeDashboard } from './ui/HomeDashboard'
import { HomeDeck } from './ui/HomeDeck'
import { OfflineBadge } from './ui/OfflineBadge'
import { OrderFormViewer } from './ui/OrderFormViewer'
import { OrderImportSheet } from './ui/OrderImportSheet'
import { OrdersInbox } from './ui/OrdersInbox'
import { PublishSheet } from './ui/PublishSheet'
import { ShopEditor } from './ui/ShopEditor'
import { useOrdersInbox } from './ui/useOrdersInbox'
import { SharePreviewCard } from './ui/SharePreviewCard'
import { VersionHistorySheet } from './ui/VersionHistorySheet'


// Its own chunk, so a returning user never downloads the landing page (Requirement 8.13).
const LandingPage = lazy(() => import('./landing/page/LandingPage'))
type SharedLink = Extract<LinkDecodeResult, { kind: 'stack' | 'orderForm' }>

function useStacks(): StackRow[] | null {
  const [rows, setRows] = useState<StackRow[] | null>(null)
  useEffect(() => {
    const sub = liveQuery(() => listStacks(db)).subscribe({ next: setRows })
    return () => sub.unsubscribe()
  }, [])
  return rows
}

function useStackRow(id: string | null): StackRow | null {
  const [row, setRow] = useState<StackRow | null>(null)
  useEffect(() => {
    if (id === null) {
      setRow(null)
      return
    }
    const sub = liveQuery(() => getStack(db, id)).subscribe({ next: (r) => setRow(r ?? null) })
    return () => sub.unsubscribe()
  }, [id])
  return row
}

const bar: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  marginBottom: 8,
}

// A transformed ancestor becomes the containing block of the drawer's `position: fixed`.
const LIFT_CSS = `
.chat-lift { position: fixed; left: 0; right: 0; top: 0; bottom: calc(58px + env(safe-area-inset-bottom, 0px)); transform: translateZ(0); pointer-events: none; z-index: 29; }
.chat-lift > * { pointer-events: auto; }
`

function ToolButton({ label, onClick, active }: { label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      className="retro-btn"
      onClick={onClick}
      style={{ minHeight: 44, minWidth: 44, padding: '0 10px', background: active ? '#000' : '#fff', color: active ? '#fff' : '#000' }}
    >
      {label}
    </button>
  )
}

function StackScreen({
  row,
  onHome,
  setNotice,
  inboxRequest,
  onInboxHandled,
}: {
  row: StackRow
  onHome: () => void
  setNotice: (m: string) => void
  inboxRequest: string | null
  onInboxHandled: () => void
}) {
  const stack: Stack = row.stack
  const data = useStackData(db, row.id, stack)
  const [buildMode, setBuildMode] = useState(false)
  const [editing, setEditing] = useState<Component | null>(null)
  const [history, setHistory] = useState(false)
  const [importing, setImporting] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [shopOpen, setShopOpen] = useState(false)
  const [ordersOpen, setOrdersOpen] = useState(false)
  const [alertsOpen, setAlertsOpen] = useState(false)
  // A tapped Toast button or System_Notification opens this shop's Orders_Inbox (Requirements 9.6, 10.12).
  useEffect(() => {
    if (inboxRequest !== row.id) return
    setOrdersOpen(true)
    onInboxHandled()
  }, [inboxRequest, row.id, onInboxHandled])
  const inbox = useOrdersInbox(db, row.id, ordersOpen)
  // The chat drawer is fixed to the bottom and would cover a sheet's buttons, so it hides while any sheet is open.
  const sheetOpen = editing !== null || history || importing || publishing || shopOpen || ordersOpen
  const firstCollection = Object.keys(stack.collections)[0]

  const runtime: Runtime = useMemo(
    () => ({ db, stackId: row.id, data, toast: setNotice, buildMode, onEditComponent: setEditing }),
    [row.id, data, setNotice, buildMode],
  )

  const share = async () => {
    try {
      await shareStack(stack, stack.settings?.whatsapp, db)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not share.')
    }
  }

  const shareOrderForm = async () => {
    if (!firstCollection) return
    const phone = stack.settings?.whatsapp
    if (!phone) {
      setNotice('Add your WhatsApp number in the stack settings first. Customers send orders to it.')
      return
    }
    if (!window.confirm('Your WhatsApp number will be visible to anyone who opens this link. Continue?')) return
    try {
      const url = await buildOrderFormUrl(stack, firstCollection, phone, window.location.origin + window.location.pathname)
      window.open(`https://wa.me/?text=${encodeURIComponent(url)}`, '_blank')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not build the order form.')
    }
  }

  return (
    <>
      <FamilyLine forkedFrom={stack.forkedFrom} />
      <BottomBar
        onHome={onHome}
        buildMode={buildMode}
        onToggleBuildMode={() => setBuildMode((b) => !b)}
        onShop={() => setShopOpen(true)}
        hasStorefront={Boolean(stack.storefront)}
        newOrderCount={inbox.newCount}
        onOrders={() => setOrdersOpen(true)}
        moreActions={{
          history: () => setHistory(true),
          share: () => void share(),
          orderForm: () => void shareOrderForm(),
          import: () => setImporting(true),
          publish: stack.storefront ? () => setPublishing(true) : undefined,
          alerts: () => setAlertsOpen(true),
        }}
      />
      {shopOpen && (
        <ShopEditor stack={stack} stackId={row.id} db={db} onSaved={setNotice} onClose={() => setShopOpen(false)} />
      )}
      {publishing && <PublishSheet stack={stack} stackId={row.id} db={db} onClose={() => setPublishing(false)} />}
      {alertsOpen && <AlertSettingsPanel db={db} onClose={() => setAlertsOpen(false)} />}
      {ordersOpen && <OrdersInbox inbox={inbox} onClose={() => setOrdersOpen(false)} />}
      {buildMode && (
        <p className="font-body" style={{ margin: '0 0 8px', background: '#fff', border: '2px solid #000', padding: 8 }}>
          Edit mode: press and hold any item to change it.
        </p>
      )}
      <RuntimeContext.Provider value={runtime}>
        <StackRenderer stack={stack} />
      </RuntimeContext.Provider>
      {editing && (
        <EditSheet
          component={editing}
          stack={stack}
          db={db}
          stackId={row.id}
          onConfirm={() => setEditing(null)}
          onDismiss={() => setEditing(null)}
        />
      )}
      {history && <VersionHistorySheet stackId={row.id} db={db} onClose={() => setHistory(false)} />}
      {importing && firstCollection && (
        <OrderImportSheet
          db={db}
          stackId={row.id}
          catalog={{
            collectionName: firstCollection,
            fields: stack.collections[firstCollection]?.fields ?? [],
            ownerPhone: stack.settings?.whatsapp ?? '',
          }}
          onClose={() => setImporting(false)}
        />
      )}
      {/* Room for the chat drawer (120) plus the fixed bottom bar (58) and the safe area. */}
      <div style={{ height: 'calc(178px + env(safe-area-inset-bottom, 0px))' }} />
      {/* Hidden, not unmounted, so the conversation survives closing a sheet. The lifted layer
          re-bases the drawer's fixed bottom edge to sit above the bar. */}
      <style>{LIFT_CSS}</style>
      <div className="chat-lift" style={{ display: sheetOpen ? 'none' : 'block' }}>
        <ChatEditor stackId={row.id} db={db} />
      </div>
    </>
  )
}

export function HomeScreen({
  stacks,
  onOpen,
  setNotice,
  onBackToIntro,
}: {
  stacks: StackRow[]
  onOpen: (id: string) => void
  setNotice: (m: string) => void
  /** Shows the landing stack again. Changes no data and keeps the Returning_Flag. */
  onBackToIntro: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [alertsOpen, setAlertsOpen] = useState(false)
  const backUp = async () => {
    try {
      // REQ-3.8, 3.9: Owner_Tokens go into the file only after explicit confirmation.
      const includeOwnerTokens =
        (await hasOwnerTokens(db)) &&
        window.confirm(
          'Anyone who holds this backup file can manage your storefront. OK adds your shop access to the file. Cancel makes the backup without it.',
        )
      await exportBackup(db, { includeOwnerTokens })
    } catch {
      setNotice('Could not make a backup.')
    }
  }
  const restore = async (file: File | undefined) => {
    if (!file) return
    try {
      await importBackup(file, db)
      setNotice('Backup restored.')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'That backup file could not be read.')
    }
  }
  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <ToolButton label="Back to intro" onClick={onBackToIntro} />
      </div>
      <div className="retro-card" style={{ background: '#fff', border: '2px solid #000', boxShadow: '3px 3px 0 #000', padding: 16 }}>
        <h1 className="font-pixel" style={{ margin: '0 0 4px', fontSize: '1.4rem' }}>POCKET STACKS</h1>
        <p className="font-body" style={{ margin: '0 0 12px' }}>
          Tap an app to use it. Describe a new one in the box below.
        </p>
        <HomeDashboard />
        <HomeDeck stacks={stacks} onOpen={onOpen} />
        <div style={{ ...bar, marginTop: 12, marginBottom: 0 }}>
          <ToolButton label="BACK UP" onClick={() => void backUp()} />
          <ToolButton label="RESTORE" onClick={() => fileRef.current?.click()} />
          <ToolButton label="ORDER ALERTS" onClick={() => setAlertsOpen(true)} />
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e.target.files?.[0])} />
        </div>
      </div>
      {alertsOpen && <AlertSettingsPanel db={db} onClose={() => setAlertsOpen(false)} />}
      <div style={{ height: 120 }} />
      <ChatEditor
        stackId={null}
        db={db}
        onCreated={(id, message) => {
          onOpen(id)
          if (message) setNotice(message)
        }}
      />
    </>
  )
}

export default function App() {
  const [notice, setNotice] = useState<string | null>(null)
  const [link, setLink] = useState<SharedLink | null>(null)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const stacks = useStacks()
  const current = useStackRow(currentId)
  // null until the Returning_Flag has been read (REQ-1.1, 2.1, 2.4).
  const [returning, setReturning] = useState<boolean | null>(null)

  const markReturning = (): void => {
    setReturning(true)
    void setReturningFlag(db)
  }

  // Request persistent storage once, and install the starter app on first launch.
  useEffect(() => {
    void requestPersistentStorage(db, setNotice)
    void seedStarters(db)
    void ensureReturningFlag(db).then(setReturning, () => setReturning(false))
  }, [])
  // One Alert_Center and one Orders_Poller for the whole app, whichever screen is open (Requirements 9.1, 11.11).
  useEffect(() => {
    installAlertChannels()
    return startAppAlerts()
  }, [])
  useAlertTitle()
  // A Toast button or a tapped System_Notification asks for one shop's Orders_Inbox.
  const [inboxRequest, setInboxRequest] = useState<string | null>(null)
  useEffect(
    () =>
      onOpenInboxRequest((shopId) => {
        window.focus()
        setLink(null)
        setCurrentId(shopId)
        setInboxRequest(shopId)
      }),
    [],
  )

  // Detect a share link once on mount; nothing is written until the user agrees.
  useEffect(() => {
    void detectAndDecodeFragment().then((result) => {
      if (result.kind === 'stack' || result.kind === 'orderForm') setLink(result)
      else if (result.kind === 'error') setNotice(`Could not open shared link: ${result.message}`)
    })
  }, [])

  const clearInboxRequest = useCallback(() => setInboxRequest(null), [])

  // `?copy=<slug>` is the Customer_Page's "Make it mine" link (Requirement 13.2).
  const [copySlug, setCopySlug] = useState<string | null>(() => {
    const c = new URLSearchParams(window.location.search).get('copy')
    return isValidSlugFormat(c) ? c : null
  })
  const clearCopyLink = (): void => {
    setCopySlug(null)
    history.replaceState(null, '', window.location.pathname)
  }

  const clearLink = (): void => {
    setLink(null)
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  const { intro, showIntro, leaveIntro } = useIntro()
  const chosen = chooseScreen({
    linkKind: link?.kind ?? null,
    hasCurrentStack: current !== null,
    returning,
    stacksLoaded: stacks !== null,
  })
  // The intro replaces only the home screen; a link, an open app or a copy link still comes first.
  const screen = intro && chosen === 'home' && copySlug === null ? 'landing' : chosen

  return (
    <main className={screen === 'landing' ? 'min-h-full' : 'dither min-h-full flex items-start justify-center p-4'}>
      <OfflineBadge />
      <OrderAlertToasts />
      <AlertBadge hidden={screen === 'landing'} />
      <div className={screen === 'landing' ? 'w-full' : 'w-full max-w-sm'}>
        {notice !== null && !(screen === 'landing' && notice === PERSIST_NOTICE_MESSAGE) && (
          <div role="alert" className="font-body" style={{ border: '2px solid #000', background: '#fff', padding: 8, marginBottom: 8, minHeight: 44, whiteSpace: 'pre-line' }}>
            {notice}{' '}
            <button type="button" className="retro-btn" onClick={() => setNotice(null)} style={{ minHeight: 44, minWidth: 44 }}>
              OK
            </button>
          </div>
        )}
        {screen === 'orderForm' && link?.kind === 'orderForm' ? (
          <OrderFormViewer
            catalog={link.catalog}
            onSend={(order) => void sendOrder(link.catalog, order).catch((e: unknown) => setNotice(e instanceof Error ? e.message : 'Could not open WhatsApp.'))}
          />
        ) : screen === 'sharePreview' && link?.kind === 'stack' ? (
          <SharePreviewCard
            stack={link.stack}
            db={db}
            onAdd={() => {
              markReturning()
              clearLink()
              setCurrentId(null)
            }}
            onCopied={(row) => {
              markReturning()
              clearLink()
              setCurrentId(row.id)
              setNotice(PRIVATE_COPY_MESSAGE)
            }}
            onDismiss={clearLink}
          />
        ) : copySlug !== null && screen !== 'orderForm' ? (
          <CopyLinkScreen
            slug={copySlug}
            db={db}
            onCopied={(row) => {
              markReturning()
              clearCopyLink()
              setCurrentId(row.id)
              setNotice(PRIVATE_COPY_MESSAGE)
            }}
            onCancel={clearCopyLink}
          />
        ) : screen === 'stack' && current ? (
          <StackScreen
            key={current.id}
            row={current}
            onHome={() => setCurrentId(null)}
            setNotice={setNotice}
            inboxRequest={inboxRequest}
            onInboxHandled={clearInboxRequest}
          />
        ) : screen === 'home' && stacks ? (
          <HomeScreen stacks={stacks} onOpen={setCurrentId} setNotice={setNotice} onBackToIntro={showIntro} />
        ) : screen === 'landing' ? (
          <Suspense fallback={null}>
          <LandingPage
            db={db}
            onCreated={(id, message) => {
              markReturning()
              leaveIntro()
              setCurrentId(id)
              if (message) setNotice(message)
            }}
            onOpenStack={(id) => {
              setReturning(true)
              leaveIntro()
              setCurrentId(id)
            }}
            onOpenMyApps={() => {
              markReturning()
              leaveIntro()
            }}
          />
          </Suspense>
        ) : null}
      </div>
    </main>
  )
}
