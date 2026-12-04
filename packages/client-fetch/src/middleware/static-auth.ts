import { ClientLifecycle } from "@efkit/client";
import { Middleware, OnStage } from "@efkit/events";
import { Effect, Redacted } from "effect";
import { HttpClientRequest } from "effect/http";
import type { StaticAuthOptions } from "../types/auth.js";
import type { FetchCallContext } from "../types/fetch.js";

const secret = (value: string | Redacted.Redacted) =>
  typeof value === "string" ? value : Redacted.value(value);

/**
 * Credentials known up front, sent with every request: a bearer token, basic credentials, or an
 * API key in a header or query parameter.
 */
@Middleware()
export class StaticAuthMiddleware {
  @OnStage(ClientLifecycle, "auth")
  auth(context: FetchCallContext, options: StaticAuthOptions) {
    const { request } = context;
    switch (options.scheme) {
      case "bearer": {
        const token = options.token;
        return Effect.map(Effect.isEffect(token) ? token : Effect.succeed(token), (value) => {
          context.request = HttpClientRequest.bearerToken(request, value);
        });
      }
      case "basic":
        context.request = HttpClientRequest.basicAuth(request, options.username, options.password);
        return;
      case "api-key": {
        const name = options.name ?? "x-api-key";
        context.request =
          options.in === "query"
            ? HttpClientRequest.setUrlParam(request, name, options.value)
            : HttpClientRequest.setHeader(request, name, secret(options.value));
        return;
      }
    }
  }
}
