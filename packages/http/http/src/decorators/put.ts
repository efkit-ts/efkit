import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `PUT:<path>` event; the HTTP adapter derives method and path from it. */
export function Put(path: HttpRouter.PathInput) {
  return On(`PUT:${String(path)}`);
}
