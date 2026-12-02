// One clientRequestId per order attempt (REQ-4.9). The id is created lazily with crypto.randomUUID(),
// reused on retries and failures, and replaced only after success or a cart change.
export interface RequestIdHolder {
  /** Returns the current attempt id, creating it on first use. */
  current(): string
  /** Forget the id so the next attempt gets a new one (after success or a cart change). */
  reset(): void
}

export function createRequestIdHolder(generate: () => string = () => crypto.randomUUID()): RequestIdHolder {
  let id: string | undefined
  return {
    current() {
      id ??= generate()
      return id
    },
    reset() {
      id = undefined
    },
  }
}
