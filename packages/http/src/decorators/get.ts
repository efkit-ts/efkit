import type { HttpRouter } from "effect/http";
import { On } from "@effex/events";

/** Declare the `GET:<path>` event; the HTTP adapter derives method and path from it. */
export function Get(path: HttpRouter.PathInput) {
  return On(`GET:${String(path)}`);
}
