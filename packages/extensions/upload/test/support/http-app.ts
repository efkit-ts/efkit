import type { Effect, Scope } from "effect";
/** The HTTP application a server serves: one request in, one response out. */
import type { HttpServerRequest, HttpServerResponse } from "effect/http";

export type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;
