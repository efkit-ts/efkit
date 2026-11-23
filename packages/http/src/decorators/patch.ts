import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `PATCH:<path>` event; the HTTP adapter derives method and path from it. */
export function Patch(path: HttpRouter.PathInput) {
  return On(`PATCH:${String(path)}`, { defer: true });
}
