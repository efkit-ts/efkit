import { Duration, Effect, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { AccessToken, OAuthClientOptions, OAuthState } from "../types/auth.js";
import { httpClient } from "./http-client.js";

const TokenResponse = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.optionalKey(Schema.String),
  expires_in: Schema.optionalKey(Schema.Number),
  refresh_token: Schema.optionalKey(Schema.String),
});

const secret = (value: string | Redacted.Redacted) =>
  typeof value === "string" ? value : Redacted.value(value);

/** The form parameters of an RFC 6749 token request, and nothing for a grant we do not support. */
function grantParams(options: OAuthClientOptions, state: OAuthState) {
  const grant = options.grant ?? "client_credentials";
  if (grant === "client_credentials") {
    return Effect.succeed({ grant_type: grant });
  }
  const refresh = state.refreshToken ?? (options.refreshToken && secret(options.refreshToken));
  if (grant !== "refresh_token") {
    return Effect.fail(
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      new TypeError(
        `OAuth grant "${String(grant)}" is deprecated or unsupported; use client_credentials or refresh_token`,
      ),
    );
  }
  return refresh
    ? Effect.succeed({ grant_type: grant, refresh_token: refresh })
    : Effect.fail(
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        new TypeError("The refresh_token grant requires a refreshToken"),
      );
}

/** Requests an access token from `tokenUrl`. A rotated refresh token is kept in `state`. */
export function requestToken(
  options: OAuthClientOptions,
  state: OAuthState,
  tokenUrl: string,
  clientAuth: "basic" | "post",
): Effect.Effect<AccessToken, unknown> {
  const { clientId, clientSecret, scope, audience, params } = options;
  return Effect.gen(function* () {
    const grant = yield* grantParams(options, state);
    const http = yield* httpClient(options.fetch);
    const viaBasic = clientSecret !== undefined && clientAuth === "basic";
    const form: Record<string, string> = {
      ...params,
      ...grant,
      ...(scope === undefined
        ? {}
        : { scope: typeof scope === "string" ? scope : scope.join(" ") }),
      ...(audience === undefined ? {} : { audience }),
      ...(viaBasic ? {} : { client_id: clientId }),
      ...(clientSecret === undefined || viaBasic ? {} : { client_secret: secret(clientSecret) }),
    };
    const base = HttpClientRequest.bodyUrlParams(HttpClientRequest.post(tokenUrl), form);
    const request = viaBasic
      ? HttpClientRequest.basicAuth(
          base,
          encodeURIComponent(clientId),
          encodeURIComponent(secret(clientSecret)),
        )
      : base;
    const response = yield* HttpClient.filterStatusOk(http).execute(request);
    const token = yield* HttpClientResponse.schemaBodyJson(TokenResponse)(response);
    if (token.token_type !== undefined && token.token_type.toLowerCase() !== "bearer") {
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      return yield* Effect.fail(new TypeError(`Unsupported token type: ${token.token_type}`));
    }
    state.refreshToken = token.refresh_token ?? state.refreshToken;
    const skew = Duration.toMillis(options.expirySkew ?? "30 seconds");
    // A token without `expires_in` is not cached: its lifetime is unknown.
    return { value: token.access_token, ttlMs: Math.max(0, (token.expires_in ?? 0) * 1000 - skew) };
  });
}
