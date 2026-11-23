import type { HttpRouter } from "effect/http";
import { On } from "@effex/events";

/** Declare the `HEAD:<path>` event; the HTTP adapter derives method and path from it. */
export function Head(path: HttpRouter.PathInput) {
  return On(`HEAD:${String(path)}`);
}
