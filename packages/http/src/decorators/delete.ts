import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `DELETE:<path>` event; the HTTP adapter derives method and path from it. */
export function Delete(path: HttpRouter.PathInput) {
  return On(`DELETE:${String(path)}`, { defer: true });
}
