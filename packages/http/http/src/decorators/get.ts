import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `GET:<path>` event; the HTTP adapter derives method and path from it. */
export function Get(path: HttpRouter.PathInput) {
  return On(`GET:${String(path)}`);
}
