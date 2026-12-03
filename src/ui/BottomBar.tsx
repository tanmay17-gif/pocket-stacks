import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

export interface BottomBarProps {
  onHome: () => void
  buildMode: boolean
  onToggleBuildMode: () => void
  onShop: () => void
  hasStorefront: boolean
  newOrderCount: number
  onOrders: () => void
  moreActions: { history: () => void; share: () => void; orderForm: () => void; import: () => void; publish?: () => void; alerts?: () => void }
}

const CSS = `
.bottom-bar {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 30;
  display: flex; flex-wrap: nowrap; gap: 4px; box-sizing: border-box; width: 100%;
  padding: 6px 4px calc(6px + env(safe-area-inset-bottom, 0px));
  background: #fff; border-top: 2px solid #000; overflow: hidden;
}
.bottom-bar .bar-btn {
  position: relative; flex: 1 1 0; min-width: 44px; min-height: 44px; padding: 0 2px;
  font-size: 12px; line-height: 1.1; overflow: hidden; white-space: nowrap;
}
.bottom-bar .bar-badge {
  position: absolute; top: 1px; right: 1px; min-width: 16px; height: 16px; padding: 0 3px;
  background: #000; color: #fff; border: 1px solid #fff; border-radius: 8px;
  font-size: 10px; line-height: 14px; box-sizing: border-box;
}
.bottom-bar .bar-dot {
  position: absolute; top: 4px; right: 4px; width: 10px; height: 10px;
  background: #000; border: 2px solid #fff; border-radius: 50%; box-sizing: border-box;
}
.more-menu {
  position: fixed; right: 4px; bottom: calc(60px + env(safe-area-inset-bottom, 0px)); z-index: 31;
  display: flex; flex-direction: column; min-width: 160px; max-width: calc(100vw - 8px);
  background: #fff; border: 2px solid #000; box-shadow: 3px 3px 0 #000;
  animation: more-open 120ms steps(3, end) both;
}
.more-menu .more-item {
  min-height: 44px; padding: 0 14px; text-align: left; border: 0; border-radius: 0;
  border-bottom: 1px solid #000; background: #fff; box-shadow: none;
}
.more-menu .more-item:last-child { border-bottom: 0; }
.more-menu .more-item:focus-visible, .bottom-bar .bar-btn:focus-visible { outline: 3px solid #000; outline-offset: -4px; }
@keyframes more-open { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .more-menu { animation: none; } }
`

function BarButton(props: {
  label: string
  onClick: () => void
  selected?: boolean
  badge?: number
  dot?: boolean
  children?: ReactNode
  buttonRef?: React.Ref<HTMLButtonElement>
  extra?: Record<string, string | boolean>
}) {
  const { label, onClick, selected, badge, dot, buttonRef, extra } = props
  const style: CSSProperties = { background: selected ? '#000' : '#fff', color: selected ? '#fff' : '#000' }
  return (
    <button
      type="button"
      ref={buttonRef}
      className="retro-btn bar-btn"
      style={style}
      onClick={onClick}
      aria-pressed={selected === undefined ? undefined : selected}
      {...extra}
    >
      {label}
      {badge !== undefined && badge > 0 && (
        <span className="bar-badge" aria-label={`${badge} new`}>
          {badge > 99 ? '99+' : badge}
        </span>
      )}
      {dot && <span className="bar-dot" aria-label="new orders" />}
    </button>
  )
}

export function BottomBar(props: BottomBarProps) {
  const { onHome, buildMode, onToggleBuildMode, onShop, hasStorefront, newOrderCount, onOrders, moreActions } = props
  const [open, setOpen] = useState(false)
  const moreRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    setOpen(false)
    moreRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const onPointer = (e: Event) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || moreRef.current?.contains(t)) return
      close()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open, close])

  const items: Array<[string, () => void]> = [
    ['History', moreActions.history],
    ['Share', moreActions.share],
    ['Order form', moreActions.orderForm],
    ['Import', moreActions.import],
  ]
  if (hasStorefront && moreActions.publish) items.push(['Publish', moreActions.publish])
  if (moreActions.alerts) items.push(['Order alerts', moreActions.alerts])

  return (
    <>
      <style>{CSS}</style>
      <nav className="bottom-bar" aria-label="Owner toolbar">
        <BarButton label="Home" onClick={onHome} />
        <BarButton label="Edit" onClick={onToggleBuildMode} selected={buildMode} />
        <BarButton label="Shop" onClick={onShop} />
        {hasStorefront && <BarButton label="Orders" onClick={onOrders} badge={newOrderCount} />}
        <BarButton
          label="More"
          onClick={() => setOpen((o) => !o)}
          dot={!hasStorefront && newOrderCount > 0}
          buttonRef={moreRef}
          extra={{ 'aria-expanded': open, 'aria-haspopup': 'menu' }}
        />
      </nav>
      {open && (
        <div className="more-menu" role="menu" aria-label="More" ref={menuRef}>
          {items.map(([label, fn]) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              className="retro-btn more-item"
              onClick={() => {
                close()
                fn()
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
