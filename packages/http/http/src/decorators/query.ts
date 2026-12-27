import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `QUERY:<path>` event; the HTTP adapter derives method and path from it. */
export function Query(path: HttpRouter.PathInput) {
  return On(`QUERY:${String(path)}`);
}
