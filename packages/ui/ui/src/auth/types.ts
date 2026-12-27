import type { Context, Effect, Layer } from "effect";
import type { ChannelToken } from "../channel/types.js";
import type { StateStore, Store } from "../store/types.js";
import type { AuthError } from "./auth-error.js";

export type AuthServiceStore = { readonly _tag: "AuthServiceStore" };

/** The events an auth service emits on its channel. */
export type AuthChannelEvents = {
  readonly state: AuthState;
  readonly error: AuthError;
};

/** The OIDC service token returned by `createOidcClient`. */
export interface AuthServiceToken extends Context.Key<AuthServiceToken, Auth> {
  readonly layer: Layer.Layer<
    AuthServiceToken | AuthServiceStore | ChannelToken<AuthChannelEvents>
  >;
  /** @internal Used by renderer hooks to follow this service's state. */
  readonly store: Context.Key<AuthServiceStore, Store<AuthState>>;
  /** The channel of auth state and error events. */
  readonly channel: ChannelToken<AuthChannelEvents>;
}

/** The projected signed-in user: no tokens, only the identity and expiry a component renders. */
export interface AuthUser {
  readonly sub: string;
  readonly profile: Readonly<Record<string, unknown>>;
  readonly scopes: readonly string[];
  /** Unix seconds, as exposed by oidc-client-ts. */
  readonly expiresAt?: number | undefined;
}

/** The auth state a component follows; it never carries tokens. */
export interface AuthState {
  readonly status: "loading" | "anonymous" | "redirecting" | "authenticated";
  readonly user: AuthUser | null;
  readonly error: AuthError | null;
  readonly returnTo?: string | undefined;
}

/** What a sign-in callback yields: the projected user and the validated local return path. */
export interface AuthCallbackResult {
  readonly user: AuthUser;
  readonly returnTo?: string | undefined;
}

/** An Effect that fails with `AuthError`, with the Promise an event handler awaits. */
export interface AuthEffect<A> extends Effect.Effect<A, AuthError> {
  /** The result, for an event handler that awaits it instead of running the Effect. */
  promise(): Promise<A>;
}

/** Provider metadata supplied directly, in camelCase; snake_case oidc-client-ts keys are accepted too. */
export interface AuthMetadata {
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly jwksUri?: string | undefined;
  readonly userinfoEndpoint?: string | undefined;
  readonly checkSessionIframe?: string | undefined;
  readonly endSessionEndpoint?: string | undefined;
  readonly revocationEndpoint?: string | undefined;
}

/** Metadata input: camelCase fields with optional extra provider keys; validated when auth starts. */
export type AuthMetadataInput = Partial<AuthMetadata> & { readonly [key: string]: unknown };

/** Browser defaults and OIDC settings accepted by `createOidcClient`. */
export interface AuthOptions {
  authority?: string | undefined;
  clientId?: string | undefined;
  redirectUri?: string | undefined;
  postLogoutRedirectUri?: string | undefined;
  scope?: string | readonly string[] | undefined;
  responseType?: string | undefined;
  metadataUrl?: string | undefined;
  metadata?: AuthMetadataInput | undefined;
  metadataSeed?: AuthMetadataInput | undefined;
  signingKeys?: readonly unknown[] | undefined;
  loadUserInfo?: boolean | undefined;
  automaticSilentRenew?: boolean | undefined;
  monitorSession?: boolean | undefined;
  stateStore?: StateStore | undefined;
  userStore?: StateStore | undefined;
  signInMethod?: "redirect" | "popup" | undefined;
  silentRedirectUri?: string | undefined;
  clientSecret?: string | undefined;
  disablePkce?: boolean | undefined;
  prompt?: string | undefined;
  loginHint?: string | undefined;
  uiLocales?: string | undefined;
  acrValues?: string | undefined;
  resource?: string | readonly string[] | undefined;
  maxAge?: number | undefined;
  display?: string | undefined;
  extraQueryParams?: Readonly<Record<string, string | number | boolean>> | undefined;
  extraTokenParams?: Readonly<Record<string, unknown>> | undefined;
  extraHeaders?: Readonly<Record<string, string | (() => string)>> | undefined;
  requestTimeoutInSeconds?: number | undefined;
  fetchRequestCredentials?: RequestCredentials | undefined;
  refreshTokenAllowedScope?: string | undefined;
  filterProtocolClaims?: boolean | readonly string[] | undefined;
  staleStateAgeInSeconds?: number | undefined;
  mergeClaimsStrategy?: { readonly array: "replace" | "merge" } | undefined;
  popupRedirectUri?: string | undefined;
  popupPostLogoutRedirectUri?: string | undefined;
  popupWindowFeatures?: Record<string, unknown> | undefined;
  popupWindowTarget?: string | undefined;
  redirectMethod?: "replace" | "assign" | undefined;
  redirectTarget?: "top" | "self" | undefined;
  iframeNotifyParentOrigin?: string | undefined;
  iframeScriptOrigin?: string | undefined;
  silentRequestTimeoutInSeconds?: number | undefined;
  validateSubOnSilentRenew?: boolean | undefined;
  includeIdTokenInSilentRenew?: boolean | undefined;
  monitorAnonymousSession?: boolean | undefined;
  checkSessionIntervalInSeconds?: number | undefined;
  stopCheckSessionOnError?: boolean | undefined;
  revokeTokenTypes?: readonly ("access_token" | "refresh_token")[] | undefined;
  revokeTokensOnSignout?: boolean | undefined;
  includeIdTokenInSilentSignout?: boolean | undefined;
  accessTokenExpiringNotificationTimeInSeconds?: number | undefined;
  maxSilentRenewTimeoutRetries?: number | undefined;
  omitScopeWhenRequesting?: boolean | undefined;
  clientAuthentication?:
    | "client_secret_basic"
    | "client_secret_post"
    | "client_secret_jwt"
    | undefined;
  tokenEndpointAuthSigningAlg?: "HS256" | "HS384" | "HS512" | undefined;
  revokeTokenAdditionalContentTypes?: readonly string[] | undefined;
}

/** One sign-in call: the method, return path and standard OIDC parameters it adds. */
export interface SignInOptions {
  readonly method?: "redirect" | "popup" | undefined;
  readonly returnTo?: string | undefined;
  readonly prompt?: string | undefined;
  readonly loginHint?: string | undefined;
  readonly uiLocales?: string | undefined;
  readonly acrValues?: string | undefined;
  readonly resource?: string | readonly string[] | undefined;
  readonly maxAge?: number | undefined;
  readonly display?: string | undefined;
  readonly extraQueryParams?: Readonly<Record<string, string | number | boolean>> | undefined;
  readonly extraTokenParams?: Readonly<Record<string, unknown>> | undefined;
}

/** One sign-out call: local sign-out skips the provider and discovery. */
export interface SignOutOptions {
  readonly local?: boolean | undefined;
  readonly extraQueryParams?: Readonly<Record<string, string | number | boolean>> | undefined;
}

/** The browser OIDC service: the actions that read and change the auth state. */
export interface Auth {
  start(this: void): AuthEffect<void>;
  discover(this: void): AuthEffect<void>;
  handleCallback(this: void, url?: string): AuthEffect<AuthCallbackResult | null>;
  signIn(this: void, options?: SignInOptions): AuthEffect<void>;
  signOut(this: void, options?: SignOutOptions): AuthEffect<void>;
  renew(this: void): AuthEffect<void>;
  accessToken(
    this: void,
    options?: { readonly renewIfExpired?: boolean | undefined },
  ): AuthEffect<string | null>;
}
