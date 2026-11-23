import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `TRACE:<path>` event; the HTTP adapter derives method and path from it. */
export function Trace(path: HttpRouter.PathInput) {
  return On(`TRACE:${String(path)}`, { defer: true });
}
