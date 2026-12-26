import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `HEAD:<path>` event; the HTTP adapter derives method and path from it. */
export function Head(path: HttpRouter.PathInput) {
  return On(`HEAD:${String(path)}`);
}
