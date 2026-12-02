/**
 * Token_Module: async, Web Crypto only (Requirements 3.1, 3.5, 3.12, 3.13).
 * Runs unchanged in the browser, the Lambda (Node 22) and the Local_Dev_API.
 * No Node `crypto` import and no `Buffer`.
 */

const TOKEN_BYTES = 32

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Lowercase hex of raw bytes. */
export function toHex(bytes: Uint8Array): string {
  let out = ''
  for (const b of bytes) out += b.toString(16).padStart(2, '0')
  return out
}

/** Random bytes from `crypto.getRandomValues`, base64url encoded. */
export function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  globalThis.crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

/** >= 32 random bytes from crypto.getRandomValues, base64url encoded (43 chars). */
export async function generateOwnerToken(): Promise<string> {
  return randomBase64Url(TOKEN_BYTES)
}

/** SHA-256 of the UTF-8 token via crypto.subtle.digest, lowercase hex. */
export async function hashToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
  return toHex(new Uint8Array(digest))
}

/**
 * Constant-time comparison of two hex strings. XOR accumulator with no early exit.
 * Strings of different length are never equal.
 */
export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Hashes `presented`, then compares with `storedHash` in constant time. False for missing or malformed input. */
export async function verifyToken(
  presented: string | undefined,
  storedHash: string,
): Promise<boolean> {
  if (typeof presented !== 'string' || presented.length === 0) return false
  if (typeof storedHash !== 'string' || storedHash.length === 0) return false
  const presentedHash = await hashToken(presented)
  return constantTimeEqualHex(presentedHash, storedHash)
}
