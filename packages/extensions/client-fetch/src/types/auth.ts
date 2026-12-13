import type { Deferred, Duration, Effect, Redacted } from "effect";

type Secret = string | Redacted.Redacted;

/** Credentials known up front. */
export type StaticAuthOptions =
  | {
      readonly scheme: "bearer";
      /** The token, or an Effect that reads it each time (a rotated secret, a config service). */
      readonly token: Secret | Effect.Effect<Secret, unknown>;
    }
  | { readonly scheme: "basic"; readonly username: string; readonly password: Secret }
  | {
      readonly scheme: "api-key";
      /** The header or query parameter name. Defaults to `x-api-key`. */
      readonly name?: string;
      readonly value: Secret;
      /** Defaults to `header`. */
      readonly in?: "header" | "query";
    };

/**
 * An OAuth 2 client. Only the flows that are not deprecated: `client_credentials`, and
 * `refresh_token` when the application already holds a refresh token. The password and implicit
 * grants are rejected.
 */
export interface OAuthClientOptions {
  readonly clientId: string;
  readonly clientSecret?: Secret;
  /** How the secret is sent: `basic` (the default) or in the form body as `post`. */
  readonly clientAuth?: "basic" | "post";
  readonly grant?: "client_credentials" | "refresh_token";
  /** Required by the `refresh_token` grant. A rotated refresh token replaces it. */
  readonly refreshToken?: Secret;
  readonly scope?: string | readonly string[];
  readonly audience?: string;
  /** Extra form parameters for the token request. */
  readonly params?: Readonly<Record<string, string>>;
  /** A cached token is renewed this long before it expires. Defaults to 30 seconds. */
  readonly expirySkew?: Duration.Input;
  /** The fetch implementation for the token and discovery requests. Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
}

/** Calls an OAuth 2 token endpoint, then sends the access token as a bearer token. */
export interface TokenEndpointAuthOptions extends OAuthClientOptions {
  readonly tokenUrl: string;
}

/** Discovers the token endpoint from the OpenID Connect issuer, then behaves like the token endpoint. */
export interface OidcAuthOptions extends OAuthClientOptions {
  readonly issuer: string;
  /** How long the discovery document is cached. Defaults to one hour. */
  readonly discoveryTtl?: Duration.Input;
}

/** A value cached until `expiresAt`, loaded by one request at a time. */
export interface Memo<A> {
  value?: { readonly value: A; readonly expiresAt: number } | undefined;
  inflight?: Deferred.Deferred<A, unknown> | undefined;
}

export interface AccessToken {
  readonly value: string;
  readonly ttlMs: number;
}

export interface OAuthState {
  readonly token: Memo<string>;
  readonly discovery: Memo<{
    readonly tokenEndpoint: string;
    readonly clientAuth: "basic" | "post";
  }>;
  refreshToken: string | undefined;
}
