// Stack sharing (DS-SHARE). Structure only: record rows are never included.
// Nothing here sends a message; the user always taps Send in WhatsApp.

import type { Stack } from "../schema/stack";
import type { PocketStacksDB } from "../data/db";
import { encode, encodeUnbounded } from "./codec";
import { stripImageIds } from "../photos/stripPhotos";
import { stripPublishState } from "../storefront/publicationStore";

export type ShareUrlResult =
  | { kind: "url"; url: string }
  | { kind: "overflow"; blob: Blob; filename: string };

export const PHONE_WARNING =
  "Your phone number will be visible in the link you are about to share. Continue?";

/** Strips all record data; encodes only stack structure. */
export async function buildShareUrl(stack: Stack, baseUrl: string): Promise<ShareUrlResult> {
  const clean = stripPublishState(stack);
  const structureOnly = stripImageIds({
    schemaVersion: clean.schemaVersion,
    name: clean.name,
    version: clean.version,
    forkedFrom: clean.forkedFrom,
    collections: clean.collections,
    cards: clean.cards,
    questions: clean.questions,
    settings: clean.settings,
  });
  const json = JSON.stringify(structureOnly);
  const result = await encode(json);
  if (result.ok) {
    return { kind: "url", url: `${baseUrl}#${result.value}` };
  }
  const content = await encodeUnbounded(json);
  const date = new Date().toISOString().slice(0, 10);
  const safeName = stack.name.replace(/[\\/:*?"<>|]/g, "_");
  return {
    kind: "overflow",
    blob: new Blob([content], { type: "text/plain" }),
    filename: `pocket-stacks-${safeName}-${date}.txt`,
  };
}

/** Opens https://wa.me/{phone}?text={url} in a new tab. Never sends automatically. */
export function openWaMe(contentUrl: string, phone: string | undefined): void {
  const url = `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(contentUrl)}`;
  window.open(url, "_blank");
}

function downloadBlob(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(href);
  }
}

/**
 * Shares a stack. If ownerPhone is defined, the owner must confirm the
 * phone-number warning before any wa.me link is generated.
 */
export async function shareStack(
  stack: Stack,
  ownerPhone: string | undefined,
  _db: PocketStacksDB,
): Promise<void> {
  if (ownerPhone !== undefined && !window.confirm(PHONE_WARNING)) {
    return;
  }

  const result = await buildShareUrl(stack, window.location.origin + window.location.pathname);

  if (result.kind === "overflow") {
    downloadBlob(result.blob, result.filename);
    return;
  }

  if (typeof navigator.share !== "function") {
    openWaMe(result.url, ownerPhone);
    return;
  }
  try {
    await navigator.share({ url: result.url });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "NotAllowedError" || name === "AbortError") {
      openWaMe(result.url, ownerPhone);
      return;
    }
    throw e;
  }
}
