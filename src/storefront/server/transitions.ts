import type { OrderStatus } from '../api/contract'

/** Allowed Order_Status transitions (Requirement 6.1). */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['accepted', 'cancelled'],
  accepted: ['ready', 'cancelled'],
  ready: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
}

/** True when `from` to `to` is allowed. Same-to-same is handled by the caller (Requirement 6.5). */
export function isAllowedTransition(from: OrderStatus, to: OrderStatus): boolean {
  return Object.hasOwn(ALLOWED_TRANSITIONS, from) && ALLOWED_TRANSITIONS[from].includes(to)
}
