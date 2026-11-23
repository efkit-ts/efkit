import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `HEAD:<path>` event; the HTTP adapter derives method and path from it. */
export function Head(path: HttpRouter.PathInput) {
  return On(`HEAD:${String(path)}`, { defer: true });
}
