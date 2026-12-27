import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { HttpBodySchema } from "../types/payload.js";
import { builtInParser } from "./body-parsers.js";

export interface BodyParsers {
  readonly custom: ReadonlyMap<string, BodyParser>;
  readonly explicit?: BodyParser;
}

class InvalidBodyContentType extends TypeError {
  readonly _tag = "InvalidBodyContentType";
}

export function prepareBodyReader(expected: HttpBodySchema["contentType"], parsers?: BodyParsers) {
  const explicit = parsers?.explicit;
  if (explicit && expected === undefined) {
    return (request: HttpServerRequest.HttpServerRequest) => explicit.parse(request);
  }
  const fixed =
    explicit ??
    (expected === undefined
      ? undefined
      : (parsers?.custom.get(expected) ?? builtInParser(expected)));
  return (request: HttpServerRequest.HttpServerRequest) => {
    const actual = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    if (expected !== undefined && actual !== expected) {
      return Effect.fail(new InvalidBodyContentType(`Expected HTTP body content type ${expected}`));
    }
    const parser =
      fixed ??
      (actual === undefined ? undefined : parsers?.custom.get(actual)) ??
      builtInParser(actual);
    if (!parser) {
      return Effect.fail(
        new InvalidBodyContentType(`Unsupported HTTP body content type: ${actual ?? "missing"}`),
      );
    }
    return parser.parse(request);
  };
}
