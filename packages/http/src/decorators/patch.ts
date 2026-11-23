import type { HttpRouter } from "effect/http";
import { On } from "@effex/events";

/** Declare the `PATCH:<path>` event; the HTTP adapter derives method and path from it. */
export function Patch(path: HttpRouter.PathInput) {
  return On(`PATCH:${String(path)}`);
}
