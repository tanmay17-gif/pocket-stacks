// DS-IMPORT. Order code decoding and import. Purely local: no network requests,
// no eval, no innerHTML (REQ-11.1, REQ-12.3, REQ-14.1-14.3, REQ-14.6).

import type { PocketStacksDB } from "../data/db";
import { insertImport, listImports } from "../data/repositories/importsRepo";
import { insertRecord } from "../data/repositories/recordsRepo";
import { decode } from "./codec";
import { OrderDataSchema, type Catalog, type OrderData } from "./orderForm";

export type ImportResult =
  | { status: "ok" }
  | { status: "duplicate" }
  | { status: "priceMismatch"; fields: string[] }
  | { status: "error"; message: string };

/**
 * Decodes and validates an order code. Never writes to the database; that is
 * confirmImport's job.
 */
export async function decodeOrderCode(
  raw: string,
  db: PocketStacksDB,
  stackId: string,
  catalog: Catalog,
): Promise<ImportResult> {
  // 1. Codec decode (no DB touched on failure).
  const decoded = await decode(raw);
  if (!decoded.ok) return { status: "error", message: decoded.error };

  // 2. JSON parse.
  let json: unknown;
  try {
    json = JSON.parse(decoded.value);
  } catch {
    return { status: "error", message: "malformed order code" };
  }

  // 3. Schema validation.
  const parsed = OrderDataSchema.safeParse(json);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    return { status: "error", message: message || "invalid order data" };
  }
  const orderData = parsed.data;

  // 4. Duplicate detection (read only).
  const existing = await listImports(db, stackId);
  if (existing.some((row) => row.orderCode === raw)) {
    return { status: "duplicate" };
  }

  // 5. Money/number conformance.
  const mismatched: string[] = [];
  for (const field of catalog.fields) {
    if (field.type !== "money" && field.type !== "number") continue;
    const value = orderData.fields[field.name];
    const ok =
      typeof value === "number" &&
      Number.isFinite(value) &&
      (field.type === "money" ? Number.isInteger(value) : true);
    if (!ok) mismatched.push(field.name);
  }
  if (mismatched.length > 0) return { status: "priceMismatch", fields: mismatched };

  return { status: "ok" };
}

/**
 * Writes one row to records and one to imports in a single atomic transaction.
 * Called only after the owner explicitly confirms. Dexie errors propagate.
 */
export async function confirmImport(
  orderData: OrderData,
  orderCode: string,
  stackId: string,
  catalog: Catalog,
  db: PocketStacksDB,
): Promise<void> {
  const createdAt = new Date().toISOString();
  await db.transaction("rw", db.records, db.imports, async () => {
    await insertRecord(db, {
      stackId,
      collectionName: catalog.collectionName,
      data: orderData.fields,
      createdAt,
    });
    await insertImport(db, {
      stackId,
      orderCode,
      data: orderData.fields,
      createdAt,
    });
  });
}
