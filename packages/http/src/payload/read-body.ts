import { Effect } from "effect";
import { httpPayloadInput } from "./input.js";
import { JsonBodyParser } from "../services/json-body-parser.js";
import { NoneParser } from "../services/none-parser.js";
import { FormBodyParser } from "../services/form-body-parser.js";
import { bodySchema } from "./body-schema.js";
import type { Schema } from "effect";
import type { HttpBodySchema } from "../types/payload.js";
import type { HttpEventContext } from "../types/context.js";

const json = new JsonBodyParser();
const text = new NoneParser();
const form = new FormBodyParser();

export function readBody(context: HttpEventContext, body: HttpBodySchema | Schema.Constraint) {
  const options = bodySchema(body);
  const actual = context.request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (options.contentType !== undefined && actual !== options.contentType)
    return Effect.fail(new TypeError(`Expected HTTP body content type ${options.contentType}`));
  const parsers = context.store.get(httpPayloadInput).bodyParsers;
  const custom = actual === undefined ? undefined : parsers?.custom.get(actual);
  const parser =
    parsers?.explicit ??
    custom ??
    (actual === "application/json" || /^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(actual ?? "")
      ? json
      : actual === "text/plain"
        ? text
        : actual === "application/x-www-form-urlencoded"
          ? form
          : undefined);
  if (!parser)
    return Effect.fail(new TypeError(`Unsupported HTTP body content type: ${actual ?? "missing"}`));
  return parser.parse(context.request);
}
