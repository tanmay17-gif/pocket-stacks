// DS-DECODE-LINK. Detects and decodes a share link in the URL fragment.
// Never writes to the database (REQ-3.3).

import { StackSchema, type Stack } from "../schema/stack";
import { stripImageIds } from "../photos/stripPhotos";
import { decode } from "./codec";
import { OrderFormPayloadSchema, type Catalog } from "./orderForm";

export type LinkDecodeResult =
  | { kind: "stack"; stack: Stack }
  | { kind: "orderForm"; catalog: Catalog; phone: string }
  | { kind: "none" }
  | { kind: "error"; message: string };

export async function detectAndDecodeFragment(): Promise<LinkDecodeResult> {
  try {
    const hash = window.location.hash.slice(1);
    if (hash === "") return { kind: "none" };

    const decoded = await decode(hash);
    if (!decoded.ok) return { kind: "error", message: decoded.error };

    let json: unknown;
    try {
      json = JSON.parse(decoded.value);
    } catch (e) {
      if (e instanceof SyntaxError) {
        return { kind: "error", message: "malformed JSON in fragment" };
      }
      throw e;
    }

    const stack = StackSchema.safeParse(json);
    if (stack.success) return { kind: "stack", stack: stripImageIds(stack.data) };

    const catalog = OrderFormPayloadSchema.safeParse(json);
    if (catalog.success) {
      return { kind: "orderForm", catalog: catalog.data, phone: catalog.data.ownerPhone };
    }

    return { kind: "error", message: "unrecognised fragment content" };
  } catch (e) {
    return {
      kind: "error",
      message: e instanceof Error ? `could not read share link: ${e.message}` : "could not read share link",
    };
  }
}
