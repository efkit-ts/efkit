import type { HttpRouter } from "effect/http";
import { On } from "@effex/events";

/** Declare the `TRACE:<path>` event; the HTTP adapter derives method and path from it. */
export function Trace(path: HttpRouter.PathInput) {
  return On(`TRACE:${String(path)}`);
}
