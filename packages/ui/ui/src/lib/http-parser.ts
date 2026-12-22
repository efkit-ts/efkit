import { Effect, Schema } from "effect";
import { HttpClientError, HttpClientResponse } from "effect/http";
import type { ResponseParser, TypedRequestOptions } from "../types/http.js";

const defaultParser: ResponseParser<unknown, HttpClientError.HttpClientError> = (response) =>
  Effect.flatMap(response.json, (value) => {
    if (value !== null) {
      return Effect.succeed(value);
    }
    return Effect.orElseSucceed(
      Effect.map(response.text, (text) => (text === "" ? undefined : null)),
      () => null,
    );
  });

function schemaParser<A>(
  schema: Schema.Schema<A>,
): ResponseParser<A, HttpClientError.HttpClientError | Schema.SchemaError> {
  return ((response: HttpClientResponse.HttpClientResponse) =>
    Effect.flatMap(response.text, (text) =>
      text === ""
        ? Effect.succeed(undefined as A)
        : HttpClientResponse.schemaBodyJson(schema)(response),
    )) as unknown as ResponseParser<A, HttpClientError.HttpClientError | Schema.SchemaError>;
}

/** Resolves the parser for one typed request: call schema/parser, then client parser, then JSON. */
export function resolveParser(
  configured: ResponseParser<unknown, unknown> | undefined,
  options?: TypedRequestOptions<unknown, unknown>,
): ResponseParser<unknown, unknown> {
  if (options?.schema !== undefined) {
    const schema = options.schema;
    if (Schema.isSchema(schema)) {
      return schemaParser(schema as Schema.Schema<unknown>) as ResponseParser<unknown, unknown>;
    }
    if (typeof schema === "function") {
      return schema as ResponseParser<unknown, unknown>;
    }
    throw new TypeError("schema must be an Effect Schema or a response parser");
  }
  if (options?.parser !== undefined) {
    return options.parser as ResponseParser<unknown, unknown>;
  }
  return configured ?? (defaultParser as ResponseParser<unknown, unknown>);
}
