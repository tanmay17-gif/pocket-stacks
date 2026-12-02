import { useCallback, useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { Component } from '../schema/stack'

const MOVE_TOLERANCE_PX = 8

export interface LongPressHandlers {
  onPointerDown: (event: ReactPointerEvent) => void
  onPointerMove: (event: ReactPointerEvent) => void
  onPointerUp: (event: ReactPointerEvent) => void
  onPointerCancel: (event: ReactPointerEvent) => void
}

/**
 * Fires `onLongPress` after the pointer is held for `threshold` ms without
 * moving more than 8 px (REQ-4.1). A release before the threshold cancels the
 * timer so the tap behaves normally (REQ-4.2).
 */
export function useLongPress(onLongPress: () => void, threshold = 500): LongPressHandlers {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef({ x: 0, y: 0 })
  const callback = useRef(onLongPress)
  useEffect(() => {
    callback.current = onLongPress
  })

  const cancel = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  useEffect(() => cancel, [cancel])

  const onPointerDown = useCallback(
    (event: ReactPointerEvent) => {
      cancel()
      start.current = { x: event.clientX, y: event.clientY }
      timer.current = setTimeout(() => {
        timer.current = null
        callback.current()
        event.preventDefault()
      }, threshold)
    },
    [cancel, threshold],
  )

  const onPointerMove = useCallback(
    (event: ReactPointerEvent) => {
      if (timer.current === null) return
      const dx = event.clientX - start.current.x
      const dy = event.clientY - start.current.y
      if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) cancel()
    },
    [cancel],
  )

  return { onPointerDown, onPointerMove, onPointerUp: cancel, onPointerCancel: cancel }
}

export interface ComponentWrapperProps {
  children: ReactNode
  component: Component
  onEdit: () => void
}

/**
 * Wraps a rendered component in build mode. A long press invokes `onEdit`
 * (REQ-4.1); a short tap propagates to the wrapped component (REQ-4.2). The
 * dashed outline is the build-mode affordance; children render unchanged.
 */
export function ComponentWrapper({ children, component, onEdit }: ComponentWrapperProps) {
  const handlers = useLongPress(onEdit)
  return (
    <div
      {...handlers}
      data-component-type={component.type}
      style={{ outline: '1px dashed #000', outlineOffset: '2px' }}
    >
      {children}
    </div>
  )
}
