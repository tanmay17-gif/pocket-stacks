// Bill sharing and payment reminders (DS-SHARE, DS-REMIND).
// Never sends anything automatically: wa.me links open in a new tab and the owner taps Send.
// No network calls are made here.

import type { Settings } from "../schema/stack";
import { openWaMe } from "../share/stackShare";
import { formatMinorUnits } from "./pdfGenerator";
import type { BillData } from "./types";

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

function errorName(err: unknown): string {
  return typeof err === "object" && err !== null && "name" in err
    ? String((err as { name: unknown }).name)
    : "";
}

/**
 * Shares the PDF via the Web Share API, falling back to a download, then opens a
 * wa.me summary link. REQ-5.1-5.7.
 */
export async function shareBill(
  blob: Blob,
  billData: BillData,
  settings: Settings,
): Promise<void> {
  const filename = `bill-${billData.billNumber}.pdf`;
  const file = new File([blob], filename, { type: "application/pdf" });

  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  if (canShare) {
    try {
      await navigator.share({ files: [file] });
    } catch (err) {
      const name = errorName(err);
      if (name === "NotAllowedError" || name === "NotSupportedError") {
        downloadBlob(blob, filename);
      } else if (name !== "AbortError") {
        throw err;
      }
      // AbortError: the user dismissed the share sheet; continue to the summary link.
    }
  } else {
    downloadBlob(blob, filename);
  }

  const summary = [
    settings.shopName ?? billData.shopName ?? "",
    `Bill: ${billData.billNumber}`,
    `Total: ${formatMinorUnits(billData.netTotal, billData.currency)}`,
    `Balance due: ${formatMinorUnits(billData.balanceDue, billData.currency)}`,
  ].join("\n");

  // openWaMe applies encodeURIComponent itself, so pass the raw text.
  openWaMe(summary, settings.whatsapp);
}

/** True iff a payment reminder is appropriate (balanceDue > 0). REQ-6.5. */
export function canSendReminder(billData: BillData): boolean {
  return billData.balanceDue > 0;
}

/** Opens a wa.me reminder link. No-op when nothing is owed. REQ-6.1-6.4. */
export function sendReminder(billData: BillData, settings: Settings): void {
  if (!canSendReminder(billData)) return;
  const message = `Hi ${billData.customerName}, your balance of ${formatMinorUnits(
    billData.balanceDue,
    billData.currency,
  )} is due on bill ${billData.billNumber}.`;
  openWaMe(message, settings.whatsapp);
}
