import type * as HttpRouter from "effect/http/HttpRouter";
import { On } from "@efkit/events";

/** Declare the `PATCH:<path>` event; the HTTP adapter derives method and path from it. */
export function Patch(path: HttpRouter.PathInput) {
  return On(`PATCH:${String(path)}`);
}
