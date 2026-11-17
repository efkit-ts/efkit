import { Effect } from "effect";
import type { HttpBodySchema } from "../types/payload.js";
import type { HttpEventContext } from "../types/context.js";

export function readBody(context: HttpEventContext, options: HttpBodySchema) {
  const actual = context.request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (actual !== options.contentType)
    return Effect.fail(new TypeError(`Expected HTTP body content type ${options.contentType}`));
  return options.contentType === "text/plain" ? context.request.text : context.request.json;
}
