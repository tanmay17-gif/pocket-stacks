import { useCallback, useEffect, useRef, useState } from 'react'
import type { PocketStacksDB } from '../data/db'
import type { Order, OrderStatus } from '../storefront/api/contract'
import { importOrders } from '../storefront/orderImporter'
import {
  changeOrderStatus,
  countNewOrders,
  findArrivedOrders,
  loadOrderSound,
  mergeOrders,
  playOrderSound,
  saveOrderSound,
  startInboxPolling,
  type StatusChangeResult,
} from '../storefront/ordersInbox'

export interface OrdersInboxState {
  orders: Order[]
  newCount: number
  authRejected: boolean
  soundOn: boolean
  /** True once a publication row exists and polling started. */
  published: boolean
  setSound: (on: boolean) => void
  changeStatus: (orderId: string, status: OrderStatus) => Promise<StatusChangeResult | undefined>
}

/**
 * Polls orders for a stack while mounted. Starts nothing when the stack has no publication
 * (Requirement 6.18). Imports each batch into Local_Records, keeps the list, and plays the
 * order sound for newly arrived orders only when the owner turned it on.
 */
export function useOrdersInbox(db: PocketStacksDB, stackId: string): OrdersInboxState {
  const [orders, setOrders] = useState<Order[]>([])
  const [authRejected, setAuthRejected] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [pub, setPub] = useState<{ slug: string; ownerToken: string } | null>(null)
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
    let stop: (() => void) | undefined
    let live = true
    known.current = new Set()
    seeded.current = false
    void startInboxPolling(db, stackId, {
      onReady: (p) => live && setPub(p),
      onAuthRejected: () => live && setAuthRejected(true),
      onOrders: (batch) => {
        if (!live) return
        // The first batch only seeds the known set so old orders do not ring.
        const arrived = seeded.current ? findArrivedOrders(known.current, batch) : []
        for (const o of batch) known.current.add(o.orderId)
        seeded.current = true
        if (arrived.length > 0 && soundRef.current) playOrderSound()
        setOrders((cur) => mergeOrders(cur, batch))
      },
    }).then((s) => {
      if (live) stop = s
      else s()
    })
    return () => {
      live = false
      stop?.()
    }
  }, [db, stackId])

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
      if (!pub) return undefined
      const result = await changeOrderStatus(pub.slug, pub.ownerToken, orderId, status)
      if (result.kind === 'updated' || result.kind === 'conflict') {
        // On a 409 the response carries the current order, so the list shows its status (6.20).
        setOrders((cur) => mergeOrders(cur, [result.order]))
        // Update the local record now, so the Home dashboard stops counting it as new without waiting for a poll.
        void importOrders([result.order], stackId, db).catch(() => undefined)
      } else if (result.kind === 'unauthorized') {
        setAuthRejected(true)
      }
      return result
    },
    [pub, stackId, db],
  )

  return { orders, newCount: countNewOrders(orders), authRejected, soundOn, published: pub !== null, setSound, changeStatus }
}
