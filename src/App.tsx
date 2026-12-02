import { liveQuery } from 'dexie'
import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from './data/db'
import type { StackRow } from './data/db'
import { exportBackup, hasOwnerTokens, importBackup } from './data/backup'
import { getStack, listStacks } from './data/repositories/stacksRepo'
import { requestPersistentStorage } from './data/storage'
import { useStackData } from './data/useStackData'
import { StackRenderer } from './engine/StackRenderer'
import { RuntimeContext, type Runtime } from './engine/runtime'
import { seedStarters } from './data/seed'
import type { Component, Stack } from './schema/stack'
import { detectAndDecodeFragment, type LinkDecodeResult } from './share/linkHandler'
import { sendOrder } from './share/orderForm'
import { buildOrderFormUrl } from './share/orderForm'
import { shareStack } from './share/stackShare'
import { ChatEditor } from './ui/ChatEditor'
import { EditSheet } from './ui/EditSheet'
import { HomeDashboard } from './ui/HomeDashboard'
import { OfflineBadge } from './ui/OfflineBadge'
import { OrderFormViewer } from './ui/OrderFormViewer'
import { OrderImportSheet } from './ui/OrderImportSheet'
import { OrdersInbox } from './ui/OrdersInbox'
import { PublishSheet } from './ui/PublishSheet'
import { ShopEditor } from './ui/ShopEditor'
import { useOrdersInbox } from './ui/useOrdersInbox'
import { SharePreviewCard } from './ui/SharePreviewCard'
import { VersionHistorySheet } from './ui/VersionHistorySheet'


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

function ToolButton({ label, onClick, active }: { label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      className="retro-btn"
      onClick={onClick}
      style={{ minHeight: 44, padding: '0 10px', background: active ? '#000' : '#fff', color: active ? '#fff' : '#000' }}
    >
      {label}
    </button>
  )
}

function StackScreen({
  row,
  onHome,
  setNotice,
}: {
  row: StackRow
  onHome: () => void
  setNotice: (m: string) => void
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
  const inbox = useOrdersInbox(db, row.id)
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
      <div style={bar}>
        <ToolButton label="⌂ HOME" onClick={onHome} />
        <ToolButton label="EDIT" active={buildMode} onClick={() => setBuildMode((b) => !b)} />
        <ToolButton label="HISTORY" onClick={() => setHistory(true)} />
        <ToolButton label="SHARE" onClick={() => void share()} />
        <ToolButton label="ORDER FORM" onClick={() => void shareOrderForm()} />
        <ToolButton label="IMPORT" onClick={() => setImporting(true)} />
        <ToolButton label="SHOP" onClick={() => setShopOpen(true)} />
        {stack.storefront && <ToolButton label="PUBLISH" onClick={() => setPublishing(true)} />}
        {stack.storefront && (
          <ToolButton
            label={inbox.newCount > 0 ? `ORDERS (${inbox.newCount})` : 'ORDERS'}
            onClick={() => setOrdersOpen(true)}
          />
        )}
      </div>
      {shopOpen && (
        <ShopEditor stack={stack} stackId={row.id} db={db} onSaved={setNotice} onClose={() => setShopOpen(false)} />
      )}
      {publishing && <PublishSheet stack={stack} stackId={row.id} db={db} onClose={() => setPublishing(false)} />}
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
      <div style={{ height: 120 }} />
      {/* Hidden, not unmounted, so the conversation survives closing a sheet. */}
      <div style={{ display: sheetOpen ? 'none' : 'contents' }}>
        <ChatEditor stackId={row.id} db={db} />
      </div>
    </>
  )
}

function HomeScreen({
  stacks,
  onOpen,
  setNotice,
}: {
  stacks: StackRow[]
  onOpen: (id: string) => void
  setNotice: (m: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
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
      <div className="retro-card" style={{ background: '#fff', border: '2px solid #000', boxShadow: '3px 3px 0 #000', padding: 16 }}>
        <h1 className="font-pixel" style={{ margin: '0 0 4px', fontSize: '1.4rem' }}>POCKET STACKS</h1>
        <p className="font-body" style={{ margin: '0 0 12px' }}>
          Tap an app to use it. Describe a new one in the box below.
        </p>
        <HomeDashboard />
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {stacks.map((s) => (
            <li key={s.id}>
              <button type="button" className="retro-btn" style={{ width: '100%', minHeight: 44, textAlign: 'left' }} onClick={() => onOpen(s.id)}>
                {s.name}
              </button>
            </li>
          ))}
        </ul>
        <div style={{ ...bar, marginTop: 12, marginBottom: 0 }}>
          <ToolButton label="BACK UP" onClick={() => void backUp()} />
          <ToolButton label="RESTORE" onClick={() => fileRef.current?.click()} />
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e.target.files?.[0])} />
        </div>
      </div>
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

  // Request persistent storage once, and install the starter app on first launch.
  useEffect(() => {
    void requestPersistentStorage(db, setNotice)
    void seedStarters(db)
  }, [])

  // Detect a share link once on mount; nothing is written until the user agrees.
  useEffect(() => {
    void detectAndDecodeFragment().then((result) => {
      if (result.kind === 'stack' || result.kind === 'orderForm') setLink(result)
      else if (result.kind === 'error') setNotice(`Could not open shared link: ${result.message}`)
    })
  }, [])

  const clearLink = (): void => {
    setLink(null)
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  return (
    <main className="dither min-h-full flex items-start justify-center p-4">
      <OfflineBadge />
      <div className="w-full max-w-sm">
        {notice !== null && (
          <div role="alert" className="font-body" style={{ border: '2px solid #000', background: '#fff', padding: 8, marginBottom: 8, minHeight: 44, whiteSpace: 'pre-line' }}>
            {notice}{' '}
            <button type="button" className="retro-btn" onClick={() => setNotice(null)} style={{ minHeight: 44, minWidth: 44 }}>
              OK
            </button>
          </div>
        )}
        {link?.kind === 'orderForm' ? (
          <OrderFormViewer
            catalog={link.catalog}
            onSend={(order) => void sendOrder(link.catalog, order).catch((e: unknown) => setNotice(e instanceof Error ? e.message : 'Could not open WhatsApp.'))}
          />
        ) : link?.kind === 'stack' ? (
          <SharePreviewCard
            stack={link.stack}
            db={db}
            onAdd={() => {
              clearLink()
              setCurrentId(null)
            }}
            onDismiss={clearLink}
          />
        ) : current ? (
          <StackScreen key={current.id} row={current} onHome={() => setCurrentId(null)} setNotice={setNotice} />
        ) : stacks ? (
          <HomeScreen stacks={stacks} onOpen={setCurrentId} setNotice={setNotice} />
        ) : null}
      </div>
    </main>
  )
}
