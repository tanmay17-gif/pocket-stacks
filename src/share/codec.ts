// Pure deflate-raw + base64url codec. No side effects, no DB access.

export type EncodeResult =
  | { ok: true; value: string }
  | { ok: false; overflow: true };

export type DecodeResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

const MAX_ENCODED_LENGTH = 4000;
const BASE64URL_RE = /^[A-Za-z0-9\-_]+$/;

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function pipe(
  input: Uint8Array,
  transform: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  // Errors surface through the readable side; avoid unhandled rejections here.
  writer.write(input as BufferSource).catch(() => {});
  writer.close().catch(() => {});
  return collect(transform.readable as ReadableStream<Uint8Array>);
}

/** Encodes without the length limit (used for the downloadable overflow file). */
export async function encodeUnbounded(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const compressed = await pipe(bytes, new CompressionStream("deflate-raw"));
  let binary = "";
  for (let i = 0; i < compressed.length; i++) {
    binary += String.fromCharCode(compressed[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function encode(text: string): Promise<EncodeResult> {
  const value = await encodeUnbounded(text);
  if (value.length > MAX_ENCODED_LENGTH) {
    return { ok: false, overflow: true };
  }
  return { ok: true, value };
}

export async function decode(encoded: string): Promise<DecodeResult> {
  if (!BASE64URL_RE.test(encoded)) {
    return { ok: false, error: "invalid base64url characters" };
  }
  try {
    let b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4 !== 0) b64 += "=";
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const decompressed = await pipe(bytes, new DecompressionStream("deflate-raw"));
    const value = new TextDecoder("utf-8", { fatal: true }).decode(decompressed);
    return { ok: true, value };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? `decode failed: ${e.message}` : "decode failed",
    };
  }
}
