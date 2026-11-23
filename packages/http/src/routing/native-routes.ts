import type { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { Effect, Scope } from "effect";

/**
 * Prepared route adapter for native server registration. The HTTP
 * composition provides one adapter per supported route shape alongside the
 * served effect; a native adapter (for example the uWS layer) reads the table
 * when it builds the request pipeline and registers `method`/`path` directly,
 * executing the prebound Effect lifecycle without a second router lookup.
 */
export interface HttpNativeRoute {
  readonly method: string;
  readonly path: string;
  readonly paramNames: readonly string[];
  readonly run: (
    request: HttpServerRequest.HttpServerRequest,
    params: Readonly<Record<string, string | undefined>>,
    searchParams: Readonly<Record<string, string | string[]>>,
  ) => Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    unknown,
    HttpServerRequest.HttpServerRequest | Scope.Scope
  >;
}

/** Route shapes native adapters can register; everything else stays on the composed router. */
export const nativeRoutes = Object.freeze({
  /** Methods with a native uWS registration counterpart. */
  methods: Object.freeze(
    new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONNECT", "TRACE"]),
  ),
});
