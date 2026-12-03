// A request to open one shop's Orders_Inbox, raised by a Toast button or a tapped System_Notification
// (Requirements 9.6, 10.12). The app shell listens and navigates.
type Listener = (shopId: string) => void

const listeners = new Set<Listener>()

export function requestOpenInbox(shopId: string): void {
  for (const l of [...listeners]) l(shopId)
}

export function onOpenInboxRequest(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
