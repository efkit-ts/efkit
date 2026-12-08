import { Effect, Option, Schema, SchemaIssue, SchemaParser } from "effect";
import { HttpServerRequest } from "effect/http";

type Value = string | readonly string[];
interface Branch {
  [key: string]: Value | Branch;
}

const maxDepth = 5;
const keyPattern = /^[^[\]]+(?:\[[^[\]]+\])*$/u;
const blockedNames = new Set(["__proto__", "constructor", "prototype"]);

function add(branch: Branch, parts: readonly string[], value: Value): boolean {
  let current = branch;
  for (const key of parts.slice(0, -1)) {
    const next = (current[key] ??= Object.create(null) as Branch);
    if (typeof next === "string" || Array.isArray(next)) {
      return false;
    }
    current = next as Branch;
  }
  const last = parts[parts.length - 1]!;
  if (Object.hasOwn(current, last)) {
    return false;
  }
  current[last] = value;
  return true;
}

function invalid(message: string) {
  return Effect.fail(new SchemaIssue.InvalidValue({ message }));
}

function bracketQuery(params: Readonly<Record<string, Value>>, url: string) {
  const start = url.indexOf("?");
  if (start !== -1) {
    try {
      decodeURIComponent(url.slice(start + 1));
    } catch {
      return invalid("Malformed query encoding");
    }
  }
  const result = Object.create(null) as Branch;
  for (const [key, value] of Object.entries(params)) {
    const parts = key.split(/[[\]]+/u).filter(Boolean);
    if (
      !keyPattern.test(key) ||
      parts.length > maxDepth + 1 ||
      parts.some((part) => blockedNames.has(part)) ||
      !add(result, parts, value)
    ) {
      return invalid("Malformed, conflicting or excessively nested query key");
    }
  }
  return Effect.succeed(result);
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
