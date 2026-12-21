import { Predicate, Schema } from "effect";
import { HttpClientResponse } from "effect/http";

const isHttpClientResponse = (value: unknown): value is HttpClientResponse.HttpClientResponse =>
  Predicate.hasProperty(value, HttpClientResponse.TypeId) &&
  value[HttpClientResponse.TypeId] === HttpClientResponse.TypeId;

/** A response outside 2xx. `body` is the parsed JSON body, if there was one. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  status: Schema.Number,
  body: Schema.Unknown,
  response: Schema.declare(isHttpClientResponse),
}) {}
