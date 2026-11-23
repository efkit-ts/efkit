import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `PUT:<path>` event; the HTTP adapter derives method and path from it. */
export function Put(path: HttpRouter.PathInput) {
  return On(`PUT:${String(path)}`, { defer: true });
}
