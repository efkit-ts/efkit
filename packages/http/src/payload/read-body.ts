import { Effect } from "effect";
import { httpBodyParsers } from "./body-parsers.js";
import { JsonBodyParser } from "../services/json-body-parser.js";
import { NoneParser } from "../services/none-parser.js";
import { FormBodyParser } from "../services/form-body-parser.js";
import { bodySchema } from "./body-schema.js";
import type { Schema } from "effect";
import type { StageTiming } from "@effex/core/runtime";
import type { HttpServerRequest } from "effect/http";
import type { HttpBodySchema } from "../types/payload.js";
import type { HttpEventContext } from "../types/context.js";

const json = new JsonBodyParser();
const text = new NoneParser();
const form = new FormBodyParser();

function builtInParser(contentType: string | undefined) {
  if (
    contentType === "application/json" ||
    /^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(contentType ?? "")
  ) {
    return json;
  }
  if (contentType === "text/plain") {
    return text;
  }
  if (contentType === "application/x-www-form-urlencoded") {
    return form;
  }
  return undefined;
}

interface TimedRequest extends HttpServerRequest.HttpServerRequest {
  readBodyWithTiming?(
    kind: "json" | "text" | "form",
    timing: Pick<StageTiming, "measure">,
  ): Effect.Effect<unknown, unknown>;
}

export function readBody(
  context: HttpEventContext,
  body: HttpBodySchema | Schema.Constraint,
  timing?: StageTiming,
) {
  const options = bodySchema(body);
  const actual = context.request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (options.contentType !== undefined && actual !== options.contentType) {
    return Effect.fail(new TypeError(`Expected HTTP body content type ${options.contentType}`));
  }
  const parsers = context.store.has(httpBodyParsers)
    ? context.store.get(httpBodyParsers)
    : undefined;
  const custom = actual === undefined ? undefined : parsers?.custom.get(actual);
  const parser = parsers?.explicit ?? custom ?? builtInParser(actual);
  if (!parser) {
    return Effect.fail(new TypeError(`Unsupported HTTP body content type: ${actual ?? "missing"}`));
  }
  const request: TimedRequest = context.request;
  if (!timing) {
    return parser.parse(request);
  }
  const kind =
    parser === json ? "json" : parser === text ? "text" : parser === form ? "form" : undefined;
  if (kind && request.readBodyWithTiming) {
    return request.readBodyWithTiming(kind, timing);
  }
  // Custom parsers and opaque transports own the read; do not pretend it was all CPU parsing.
  return timing.measure("body.read+parse", () => parser.parse(request));
}
