import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `QUERY:<path>` event; the HTTP adapter derives method and path from it. */
export function Query(path: HttpRouter.PathInput) {
  return On(`QUERY:${String(path)}`, { defer: true });
}
