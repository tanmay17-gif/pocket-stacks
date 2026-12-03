// DS-ORDER. Order form link building, order codes, and WhatsApp message composition.

import { z } from "zod";
import { FieldSchema, type Field, type Stack } from "../schema/stack";
import { stripImageIds } from "../photos/stripPhotos";
import { encode, encodeUnbounded } from "./codec";

/** The encoded payload in an order form URL fragment. */
export interface Catalog {
  collectionName: string;
  fields: Field[];
  ownerPhone: string;
}

export const CatalogSchema: z.ZodType<Catalog> = z.object({
  collectionName: z.string().min(1).max(100),
  fields: z.array(FieldSchema),
  ownerPhone: z.string().max(20),
});

/** Alias: the fragment IS a Catalog. */
export type OrderFormPayload = Catalog;
export const OrderFormPayloadSchema = CatalogSchema;

export interface OrderData {
  catalogCollectionName: string;
  fields: Record<string, unknown>;
  orderId: string;
}

export const OrderDataSchema: z.ZodType<OrderData> = z.object({
  catalogCollectionName: z.string().min(1).max(100),
  fields: z.record(z.string(), z.unknown()),
  orderId: z.string().min(1).max(100),
});

const WA_MAX_LENGTH = 4096;

/**
 * Encodes only { collectionName, fields, ownerPhone }, no record data (REQ-8.3).
 * Caller MUST show the phone-number warning before calling this (REQ-8.2).
 */
export async function buildOrderFormUrl(
  stack: Stack,
  collectionName: string,
  ownerPhone: string,
  baseUrl: string,
): Promise<string> {
  const collection = (stack.collections as Record<string, { fields: Field[] }>)[collectionName];
  if (!collection) {
    throw new Error(`Collection "${collectionName}" not found in stack`);
  }
  const catalog: Catalog = stripImageIds({
    collectionName,
    fields: collection.fields,
    ownerPhone,
  });
  const result = await encode(JSON.stringify(catalog));
  if (!result.ok) {
    throw new Error(
      `Order form for "${collectionName}" is too large to fit in a link; reduce the number of fields`,
    );
  }
  return baseUrl + "#" + result.value;
}

/** Encodes orderData; on overflow drops non-required fields and retries once. */
export async function buildOrderCode(
  orderData: OrderData,
  catalog?: Catalog,
): Promise<string> {
  const first = await encode(JSON.stringify(orderData));
  if (first.ok) return first.value;

  // Required-ness lives in the catalog; without one, no field is kept.
  const requiredNames = new Set(
    (catalog?.fields ?? []).filter((f) => f.required).map((f) => f.name),
  );
  const kept: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(orderData.fields)) {
    if (requiredNames.has(k)) kept[k] = v;
  }
  const reduced: OrderData = { ...orderData, fields: kept };
  const second = await encode(JSON.stringify(reduced));
  if (second.ok) return second.value;
  return encodeUnbounded(JSON.stringify(reduced));
}

/**
 * Composes the plain-text WhatsApp message body, capped at 4096 characters (REQ-10.3).
 */
export function composeWaMessage(
  catalog: Catalog,
  orderData: OrderData,
  orderCode: string,
): string {
  const lines: string[] = [];
  for (const field of catalog.fields) {
    const value = orderData.fields[field.name];
    if (value === undefined || value === null || value === "") continue;
    const label = field.label ?? field.name;
    lines.push(`${label}: ${String(value)}`);
  }
  const codeLine = `Order code: ${orderCode}`;
  const join = () => [...lines, codeLine].join("\n");
  let message = join();
  while (message.length > WA_MAX_LENGTH && lines.length > 0) {
    lines.pop();
    message = join();
  }
  return message;
}

/**
 * buildOrderCode -> composeWaMessage -> window.open(wa.me). Never sends anything
 * itself and makes no network calls (REQ-10.5, REQ-14.4).
 */
export async function sendOrder(catalog: Catalog, orderData: OrderData): Promise<void> {
  const orderCode = await buildOrderCode(orderData, catalog);
  const message = composeWaMessage(catalog, orderData, orderCode);
  const url = `https://wa.me/${catalog.ownerPhone}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank");
}
