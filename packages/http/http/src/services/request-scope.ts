import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as Scope from "effect/Scope";

const scopeKey = Symbol("efkit/http/request-scope");

/** The transport request scope, which can outlive an individual event. */
export const requestScope = {
  set(request: HttpServerRequest.HttpServerRequest, scope: Scope.Scope) {
    (request as unknown as Record<symbol, unknown>)[scopeKey] = scope;
  },
  get(request: HttpServerRequest.HttpServerRequest): Scope.Scope | undefined {
    return (request as unknown as Record<symbol, unknown>)[scopeKey] as Scope.Scope | undefined;
  },
} as const;
