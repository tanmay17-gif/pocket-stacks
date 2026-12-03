import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getAppPoller } from '../alerts/appAlerts'
import type { PocketStacksDB } from '../data/db'
import type { Order, OrderStatus } from '../storefront/api/contract'
import { importOrders } from '../storefront/orderImporter'
import {
  changeOrderStatus,
  countNewOrders,
  loadOrderSound,
  playOrderSound,
  saveOrderSound,
  type StatusChangeResult,
} from '../storefront/ordersInbox'
import { getPublication } from '../storefront/publicationStore'

export interface OrdersInboxState {
  orders: Order[]
  newCount: number
  authRejected: boolean
  soundOn: boolean
  /** True once a publication row exists for the stack. */
  published: boolean
  setSound: (on: boolean) => void
  changeStatus: (orderId: string, status: OrderStatus) => Promise<StatusChangeResult | undefined>
}

const NO_ORDERS: readonly Order[] = []

/**
 * Reads the orders of one stack from the shared multi-shop poller. It starts no poller of its own,
 * so two screens never poll one shop (Requirement 11.11). While `inboxOpen` is true the shop is the
 * open Orders_Inbox shop and polls every 5 s (Requirement 11.4). A stack without a publication
 * makes no request (Requirement 6.18).
 */
export function useOrdersInbox(db: PocketStacksDB, stackId: string, inboxOpen = false): OrdersInboxState {
  const poller = getAppPoller()
  const snap = useSyncExternalStore(poller.subscribe, poller.getSnapshot)
  const orders = (snap.ordersByShop[stackId] ?? NO_ORDERS) as Order[]
  const published = snap.published[stackId] === true
  const [statusRejected, setStatusRejected] = useState(false)
  const authRejected = snap.authRejected[stackId] === true || statusRejected
  const [soundOn, setSoundOn] = useState(false)
  const soundRef = useRef(false)
  const known = useRef<Set<string>>(new Set())
  const seeded = useRef(false)

  useEffect(() => {
    let live = true
    void loadOrderSound(db).then((on) => {
      if (!live) return
      soundRef.current = on
      setSoundOn(on)
    })
    return () => {
      live = false
    }
  }, [db])

  useEffect(() => {
    if (!inboxOpen) return
    poller.setOpenShop(stackId)
    return () => poller.setOpenShop(null)
  }, [poller, stackId, inboxOpen])

  useEffect(() => {
    known.current = new Set()
    seeded.current = false
  }, [stackId])

  // The Alert_Center rings once per new order, so this hook only keeps the sound switch in step.
  useEffect(() => {
    if (!published) return
    for (const o of orders) known.current.add(o.orderId)
    seeded.current = true
  }, [orders, published])

  const setSound = useCallback(
    (on: boolean) => {
      soundRef.current = on
      setSoundOn(on)
      void saveOrderSound(db, on)
      if (on) playOrderSound() // preview, triggered by the owner's tap
    },
    [db],
  )

  const changeStatus = useCallback(
    async (orderId: string, status: OrderStatus) => {
      const pub = await getPublication(db, stackId)
      if (!pub) return undefined
      const result = await changeOrderStatus(pub.slug, pub.ownerToken, orderId, status)
      if (result.kind === 'updated' || result.kind === 'conflict') {
        // On a 409 the response carries the current order, so the list shows its status (6.20).
        poller.applyOrders(stackId, [result.order])
        // Update the local record now, so the Home dashboard stops counting it as new without waiting for a poll.
        void importOrders([result.order], stackId, db).catch(() => undefined)
      } else if (result.kind === 'unauthorized') {
        setStatusRejected(true)
      }
      return result
    },
    [poller, stackId, db],
  )

  return { orders, newCount: countNewOrders(orders), authRejected, soundOn, published, setSound, changeStatus }
}
