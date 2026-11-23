import type { Exchange } from "./exchange.js";
import type { Effect } from "effect";
import type { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { Scope } from "effect";

/**
 * Runs one prebound route effect against a native exchange. The uWS layer
 * snapshots the request and path parameters first; the exchange owns writing,
 * abort and cleanup exactly like the composed-router path.
 */
export type NativeRunner = (
  work: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    unknown,
    HttpServerRequest.HttpServerRequest | Scope.Scope
  >,
  exchange: Exchange,
) => void;
