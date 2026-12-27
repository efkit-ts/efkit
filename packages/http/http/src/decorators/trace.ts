import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `TRACE:<path>` event; the HTTP adapter derives method and path from it. */
export function Trace(path: HttpRouter.PathInput) {
  return On(`TRACE:${String(path)}`);
}
