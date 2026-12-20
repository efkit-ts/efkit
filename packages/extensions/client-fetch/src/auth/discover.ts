import { Duration, Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { OAuthState, OidcAuthOptions } from "../types/auth.js";
import { httpClient } from "./http-client.js";
import { memoized } from "./memoized.js";

const Discovery = Schema.Struct({
  issuer: Schema.String,
  token_endpoint: Schema.String,
  token_endpoint_auth_methods_supported: Schema.optionalKey(Schema.Array(Schema.String)),
  grant_types_supported: Schema.optionalKey(Schema.Array(Schema.String)),
});

function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url.charAt(end - 1) === "/") {
    end--;
  }
  return url.slice(0, end);
}

/** The token endpoint and client authentication the issuer's discovery document advertises, cached. */
export function discover(options: OidcAuthOptions, state: OAuthState) {
  const issuer = withoutTrailingSlashes(options.issuer);
  const grant = options.grant ?? "client_credentials";
  return memoized(
    state.discovery,
    Effect.gen(function* () {
      const http = yield* httpClient(options.fetch);
      const response = yield* HttpClient.filterStatusOk(http).execute(
        HttpClientRequest.get(`${issuer}/.well-known/openid-configuration`),
      );
      const document = yield* HttpClientResponse.schemaBodyJson(Discovery)(response);
      if (withoutTrailingSlashes(document.issuer) !== issuer) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new TypeError(`Discovery issuer mismatch for ${issuer}`));
      }
      if (document.grant_types_supported && !document.grant_types_supported.includes(grant)) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new TypeError(`${issuer} does not support the ${grant} grant`));
      }
      // Only secret-based client authentication; `private_key_jwt` and the like are not supported.
      const methods = document.token_endpoint_auth_methods_supported ?? ["client_secret_basic"];
      const preferred =
        options.clientAuth === "post" ? "client_secret_post" : "client_secret_basic";
      const method = methods.includes(preferred)
        ? preferred
        : methods.find((item) => item === "client_secret_basic" || item === "client_secret_post");
      if (method === undefined) {
        return yield* Effect.fail(
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          new TypeError(`${issuer} offers no supported client authentication`),
        );
      }
      return {
        value: {
          tokenEndpoint: document.token_endpoint,
          clientAuth: method === "client_secret_post" ? ("post" as const) : ("basic" as const),
        },
        ttlMs: Duration.toMillis(options.discoveryTtl ?? "1 hour"),
      };
    }),
  );
}
