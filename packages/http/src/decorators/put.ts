import type { HttpRouter } from "effect/http";
import { On } from "@effex/events";

/** Declare the `PUT:<path>` event; the HTTP adapter derives method and path from it. */
export function Put(path: HttpRouter.PathInput) {
  return On(`PUT:${String(path)}`);
}
