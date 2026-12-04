import type { HttpRouter } from "effect/http";
import { On } from "@efkit/events";

/** Declare the `OPTIONS:<path>` event; the HTTP adapter derives method and path from it. */
export function Options(path: HttpRouter.PathInput) {
  return On(`OPTIONS:${String(path)}`);
}
