import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `POST:<path>` event; the HTTP adapter derives method and path from it. */
export function Post(path: HttpRouter.PathInput) {
  return On(`POST:${String(path)}`);
}
