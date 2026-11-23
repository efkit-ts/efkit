import { On } from "@effex/events";
import type { HttpRouter } from "effect/http";

/** Declare the `POST:<path>` event; the HTTP adapter derives method and path from it. */
export function Post(path: HttpRouter.PathInput) {
  return On(`POST:${String(path)}`, { defer: true });
}
