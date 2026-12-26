import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as UrlParams from "effect/http/UrlParams";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaParser from "effect/SchemaParser";
import parse from "faster-qs";

const maxDepth = 5;
const keyPattern = /^[^[\]]+(?:\[[^[\]]+\])*$/u;

function validKey(key: string, params: Readonly<Record<string, unknown>>): boolean {
  const parts = key.split(/[[\]]+/u).filter(Boolean);
  if (
    !keyPattern.test(key) ||
    parts.length > maxDepth + 1 ||
    parts.some((part) => part === "prototype" || Object.hasOwn(Object.prototype, part))
  ) {
    return false;
  }
  let prefix = parts[0]!;
  for (const part of parts.slice(1)) {
    if (Object.hasOwn(params, prefix)) {
      return false;
    }
    prefix += `[${part}]`;
  }
  return true;
}

function invalid(message: string) {
  return Effect.fail(new SchemaIssue.InvalidValue({ message }));
}

function bracketQuery(params: HttpServerRequest.ParsedSearchParams["Service"], url: string) {
  const start = url.indexOf("?");
  if (start !== -1) {
    try {
      decodeURIComponent(url.slice(start + 1));
    } catch {
      return invalid("Malformed query encoding");
    }
  }
  if (!Object.keys(params).every((key) => validKey(key, params))) {
    return invalid("Malformed, conflicting or excessively nested query key");
  }
  // Keep numeric segments as object keys, not array indices.
  return Effect.succeed(parse(UrlParams.toString(params), maxDepth, -1));
}

/** Decode the router's flat query without changing the schema used to document it. */
export function bracketedQuery<S extends Schema.Constraint>(model: S) {
  const decode = SchemaParser.decodeUnknownEffect(model);
  return Schema.middlewareDecoding<
    S,
    | S["DecodingServices"]
    | HttpServerRequest.HttpServerRequest
    | HttpServerRequest.ParsedSearchParams
  >((_input, options) =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const params = yield* HttpServerRequest.ParsedSearchParams;
      const nested = yield* bracketQuery(params, request.originalUrl);
      return Option.some(yield* decode(nested, options));
    }),
  )(model).annotate({ queryStyle: "deepObject" });
}
