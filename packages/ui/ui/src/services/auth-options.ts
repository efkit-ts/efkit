import type {
  ExtraHeader,
  OidcMetadata,
  PopupWindowFeatures,
  SigningKey,
  UserManagerSettings,
} from "oidc-client-ts";
import type { AuthOptions } from "../types/auth.js";
import type { StateStore } from "../types/store.js";
import { authError } from "./auth-error.js";
import { storageStore, type StorageLike } from "./storage-store.js";

/** Resolved browser options, including the settings handed to `UserManager`. */
export interface ResolvedAuthOptions {
  readonly authority: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly postLogoutRedirectUri: string;
  readonly scope: string;
  readonly metadataUrl: string;
  readonly metadata: Partial<OidcMetadata> | undefined;
  readonly signingKeys: readonly SigningKey[] | undefined;
  readonly loadUserInfo: boolean;
  readonly automaticSilentRenew: boolean;
  readonly monitorSession: boolean;
  readonly stateStore: StateStore;
  readonly userStore: StateStore;
  readonly signInMethod: "redirect" | "popup";
  readonly silentRedirectUri: string;
  readonly extraQueryParams: Readonly<Record<string, string | number | boolean>> | undefined;
  readonly extraTokenParams: Readonly<Record<string, unknown>> | undefined;
  readonly extraHeaders: Readonly<Record<string, ExtraHeader>> | undefined;
  readonly prompt: string | undefined;
  readonly display: string | undefined;
  readonly loginHint: string | undefined;
  readonly uiLocales: string | undefined;
  readonly acrValues: string | undefined;
  readonly maxAge: number | undefined;
  readonly resource: string | string[] | undefined;
  readonly userManagerSettings: UserManagerSettings;
}

const RESERVED_QUERY_PARAMS = new Set([
  "state",
  "nonce",
  "clientId",
  "client_id",
  "redirectUri",
  "redirect_uri",
  "responseType",
  "response_type",
  "scope",
  "code",
  "code_challenge",
  "code_challenge_method",
  "code_verifier",
  "clientSecret",
  "client_secret",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveUrl(value: unknown, origin: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || /\s/.test(value)) {
    throw authError("config", `${label} must be a valid URL`);
  }
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    throw authError("config", `${label} must be a valid URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw authError("config", `${label} must use http or https`);
  }
  return url.toString();
}

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function normalizeAuthority(value: string, origin: string): string {
  return trimTrailingSlashes(resolveUrl(value, origin, "authority"));
}

function metadataObject(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw authError("config", `${label} must be an object`);
  }
  return value;
}

function mapMetadata(value: unknown, label: string): Partial<OidcMetadata> {
  const source = metadataObject(value, label);
  const mapped: Record<string, unknown> = { ...source };
  const fields: readonly (readonly [string, string])[] = [
    ["authorizationEndpoint", "authorization_endpoint"],
    ["tokenEndpoint", "token_endpoint"],
    ["userinfoEndpoint", "userinfo_endpoint"],
    ["jwksUri", "jwks_uri"],
    ["checkSessionIframe", "check_session_iframe"],
    ["endSessionEndpoint", "end_session_endpoint"],
    ["revocationEndpoint", "revocation_endpoint"],
  ];
  for (const [camel, snake] of fields) {
    if (source[camel] !== undefined) {
      mapped[snake] = source[camel];
      delete mapped[camel];
    }
  }
  return mapped as Partial<OidcMetadata>;
}

function validateSuppliedMetadata(
  metadata: Partial<OidcMetadata>,
  authority: string,
  hasSigningKeys: boolean,
  origin: string,
): void {
  if (typeof metadata.issuer !== "string" || metadata.issuer.trim().length === 0) {
    throw authError("config", "metadata.issuer is required");
  }
  const issuer = normalizeAuthority(metadata.issuer, origin);
  if (issuer !== authority) {
    throw authError("config", "metadata.issuer does not match authority");
  }
  const required: readonly (readonly [keyof OidcMetadata, string])[] = [
    ["authorization_endpoint", "authorizationEndpoint"],
    ["token_endpoint", "tokenEndpoint"],
  ];
  for (const [key, label] of required) {
    const value = metadata[key];
    if (typeof value !== "string" || value.trim().length === 0) {
      throw authError("config", `metadata.${label} is required`);
    }
    resolveUrl(value, origin, `metadata.${label}`);
  }
  const jwks = metadata.jwks_uri;
  if (jwks !== undefined) {
    resolveUrl(jwks, origin, "metadata.jwksUri");
  } else if (!hasSigningKeys) {
    throw authError("config", "metadata.jwksUri is required");
  }
  const optional: readonly (readonly [string, string])[] = [
    ["userinfo_endpoint", "userinfoEndpoint"],
    ["check_session_iframe", "checkSessionIframe"],
    ["end_session_endpoint", "endSessionEndpoint"],
    ["revocation_endpoint", "revocationEndpoint"],
  ];
  for (const [key, label] of optional) {
    const value = (metadata as Record<string, unknown>)[key];
    if (value !== undefined) {
      resolveUrl(value, origin, `metadata.${label}`);
    }
  }
}

function defaultStore(kind: "localStorage" | "sessionStorage"): StateStore {
  let storage: StorageLike | undefined;
  try {
    storage = window[kind] as StorageLike;
  } catch {
    storage = undefined;
  }
  return storageStore(storage, { prefix: "efkit.auth." });
}

function isStateStore(value: unknown): value is StateStore {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as StateStore).get === "function" &&
    typeof (value as StateStore).set === "function" &&
    typeof (value as StateStore).remove === "function" &&
    typeof (value as StateStore).getAllKeys === "function"
  );
}

function queryParams(
  value: Readonly<Record<string, string | number | boolean>> | undefined,
  label: string,
): Record<string, string | number | boolean> | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw authError("config", `${label} must be an object`);
  }
  for (const key of Object.keys(value)) {
    if (RESERVED_QUERY_PARAMS.has(key)) {
      throw authError("config", `${label} must not contain reserved parameter ${key}`);
    }
  }
  return { ...value };
}

function tokenParams(
  value: Readonly<Record<string, unknown>> | undefined,
  label: string,
): Record<string, unknown> | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw authError("config", `${label} must be an object`);
  }
  return { ...value };
}

function headers(
  value: Readonly<Record<string, string | (() => string)>> | undefined,
): Record<string, ExtraHeader> | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw authError("config", "extraHeaders must be an object");
  }
  return { ...value };
}

function signingKeysOf(value: readonly unknown[] | undefined): SigningKey[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw authError("config", "signingKeys must be an array");
  }
  return value.map((key) => ({ ...(key as SigningKey) }));
}

function resolveMetadata(
  options: AuthOptions,
  origin: string,
): {
  readonly metadata: Partial<OidcMetadata> | undefined;
  readonly metadataIssuer: string | undefined;
  readonly metadataSeed: Partial<OidcMetadata> | undefined;
} {
  const metadata =
    options.metadata === undefined ? undefined : mapMetadata(options.metadata, "metadata");
  const metadataSeed =
    options.metadataSeed === undefined
      ? undefined
      : mapMetadata(options.metadataSeed, "metadataSeed");
  const metadataIssuer =
    metadata !== undefined && typeof metadata.issuer === "string"
      ? normalizeAuthority(metadata.issuer, origin)
      : undefined;
  return { metadata, metadataIssuer, metadataSeed };
}

function resolveStores(options: AuthOptions): {
  readonly stateStore: StateStore;
  readonly userStore: StateStore;
} {
  if (options.stateStore !== undefined && !isStateStore(options.stateStore)) {
    throw authError("config", "stateStore must implement StateStore");
  }
  if (options.userStore !== undefined && !isStateStore(options.userStore)) {
    throw authError("config", "userStore must implement StateStore");
  }
  return {
    stateStore: options.stateStore ?? defaultStore("localStorage"),
    userStore: options.userStore ?? defaultStore("sessionStorage"),
  };
}

/** Resolves `AuthOptions` against the browser location and validates every rejected setting. */
export function resolveAuthOptions(options: AuthOptions = {}): ResolvedAuthOptions {
  const current = new URL(window.location.href);
  const origin = current.origin;
  const pathname = current.pathname.startsWith("/") ? current.pathname : `/${current.pathname}`;

  if (options.responseType !== undefined && options.responseType !== "code") {
    throw authError("config", 'responseType must be "code"');
  }
  if (options.disablePkce === true || (options as Record<string, unknown>).disablePKCE === true) {
    throw authError("config", "PKCE cannot be disabled in the browser client");
  }
  if (
    options.clientSecret !== undefined ||
    (options as Record<string, unknown>).client_secret !== undefined
  ) {
    throw authError("config", "A browser OIDC client must not be given a client secret");
  }
  if (
    options.signInMethod !== undefined &&
    options.signInMethod !== "redirect" &&
    options.signInMethod !== "popup"
  ) {
    throw authError("config", 'signInMethod must be "redirect" or "popup"');
  }
  if (
    options.clientId !== undefined &&
    (typeof options.clientId !== "string" || options.clientId.trim().length === 0)
  ) {
    throw authError("config", "clientId must be a non-empty string");
  }

  const { metadata, metadataIssuer, metadataSeed } = resolveMetadata(options, origin);
  const signingKeys = signingKeysOf(options.signingKeys);
  const authority =
    options.authority !== undefined
      ? normalizeAuthority(options.authority, origin)
      : (metadataIssuer ?? trimTrailingSlashes(origin));
  if (metadata !== undefined) {
    validateSuppliedMetadata(metadata, authority, signingKeys !== undefined, origin);
  }

  const clientId = options.clientId ?? origin;
  const redirectUri =
    options.redirectUri !== undefined
      ? resolveUrl(options.redirectUri, origin, "redirectUri")
      : `${origin}${pathname}`;
  const postLogoutRedirectUri =
    options.postLogoutRedirectUri !== undefined
      ? resolveUrl(options.postLogoutRedirectUri, origin, "postLogoutRedirectUri")
      : origin;
  const silentRedirectUri =
    options.silentRedirectUri !== undefined
      ? resolveUrl(options.silentRedirectUri, origin, "silentRedirectUri")
      : redirectUri;
  const scope =
    options.scope === undefined
      ? "openid profile email"
      : typeof options.scope === "string"
        ? options.scope
        : [...options.scope].join(" ");
  const metadataUrl =
    metadata !== undefined
      ? `${authority}/.well-known/openid-configuration`
      : options.metadataUrl !== undefined
        ? resolveUrl(options.metadataUrl, origin, "metadataUrl")
        : `${authority}/.well-known/openid-configuration`;

  const extraQueryParams = queryParams(options.extraQueryParams, "extraQueryParams");
  const extraTokenParams = tokenParams(options.extraTokenParams, "extraTokenParams");
  const extraHeaders = headers(options.extraHeaders);
  const { stateStore, userStore } = resolveStores(options);
  const filterProtocolClaims =
    options.filterProtocolClaims === undefined
      ? undefined
      : typeof options.filterProtocolClaims === "boolean"
        ? options.filterProtocolClaims
        : [...options.filterProtocolClaims];
  const resource =
    options.resource === undefined
      ? undefined
      : typeof options.resource === "string"
        ? options.resource
        : [...options.resource];

  const settings: UserManagerSettings = {
    authority,
    client_id: clientId,
    redirect_uri: redirectUri,
    post_logout_redirect_uri: postLogoutRedirectUri,
    silent_redirect_uri: silentRedirectUri,
    response_type: "code",
    scope,
    metadataUrl,
    disablePKCE: false,
    loadUserInfo: options.loadUserInfo ?? false,
    automaticSilentRenew: false,
    monitorSession: options.monitorSession ?? false,
    stateStore,
    userStore,
    ...(metadata !== undefined && { metadata }),
    ...(metadataSeed !== undefined && { metadataSeed }),
    ...(signingKeys !== undefined && { signingKeys }),
    ...(options.prompt !== undefined && { prompt: options.prompt }),
    ...(options.display !== undefined && { display: options.display }),
    ...(options.loginHint !== undefined && { login_hint: options.loginHint }),
    ...(options.uiLocales !== undefined && { ui_locales: options.uiLocales }),
    ...(options.acrValues !== undefined && { acr_values: options.acrValues }),
    ...(options.maxAge !== undefined && { max_age: options.maxAge }),
    ...(resource !== undefined && { resource }),
    ...(extraQueryParams !== undefined && { extraQueryParams }),
    ...(extraTokenParams !== undefined && { extraTokenParams }),
    ...(extraHeaders !== undefined && { extraHeaders }),
    ...(options.requestTimeoutInSeconds !== undefined && {
      requestTimeoutInSeconds: options.requestTimeoutInSeconds,
    }),
    ...(options.fetchRequestCredentials !== undefined && {
      fetchRequestCredentials: options.fetchRequestCredentials,
    }),
    ...(options.refreshTokenAllowedScope !== undefined && {
      refreshTokenAllowedScope: options.refreshTokenAllowedScope,
    }),
    ...(filterProtocolClaims !== undefined && { filterProtocolClaims }),
    ...(options.staleStateAgeInSeconds !== undefined && {
      staleStateAgeInSeconds: options.staleStateAgeInSeconds,
    }),
    ...(options.mergeClaimsStrategy !== undefined && {
      mergeClaimsStrategy: { array: options.mergeClaimsStrategy.array },
    }),
    ...(options.popupRedirectUri !== undefined && {
      popup_redirect_uri: resolveUrl(options.popupRedirectUri, origin, "popupRedirectUri"),
    }),
    ...(options.popupPostLogoutRedirectUri !== undefined && {
      popup_post_logout_redirect_uri: resolveUrl(
        options.popupPostLogoutRedirectUri,
        origin,
        "popupPostLogoutRedirectUri",
      ),
    }),
    ...(options.popupWindowFeatures !== undefined && {
      popupWindowFeatures: options.popupWindowFeatures as unknown as PopupWindowFeatures,
    }),
    ...(options.popupWindowTarget !== undefined && {
      popupWindowTarget: options.popupWindowTarget,
    }),
    ...(options.redirectMethod !== undefined && { redirectMethod: options.redirectMethod }),
    ...(options.redirectTarget !== undefined && { redirectTarget: options.redirectTarget }),
    ...(options.iframeNotifyParentOrigin !== undefined && {
      iframeNotifyParentOrigin: options.iframeNotifyParentOrigin,
    }),
    ...(options.iframeScriptOrigin !== undefined && {
      iframeScriptOrigin: options.iframeScriptOrigin,
    }),
    ...(options.silentRequestTimeoutInSeconds !== undefined && {
      silentRequestTimeoutInSeconds: options.silentRequestTimeoutInSeconds,
    }),
    ...(options.validateSubOnSilentRenew !== undefined && {
      validateSubOnSilentRenew: options.validateSubOnSilentRenew,
    }),
    ...(options.includeIdTokenInSilentRenew !== undefined && {
      includeIdTokenInSilentRenew: options.includeIdTokenInSilentRenew,
    }),
    ...(options.monitorAnonymousSession !== undefined && {
      monitorAnonymousSession: options.monitorAnonymousSession,
    }),
    ...(options.checkSessionIntervalInSeconds !== undefined && {
      checkSessionIntervalInSeconds: options.checkSessionIntervalInSeconds,
    }),
    ...(options.stopCheckSessionOnError !== undefined && {
      stopCheckSessionOnError: options.stopCheckSessionOnError,
    }),
    ...(options.revokeTokenTypes !== undefined && {
      revokeTokenTypes: [...options.revokeTokenTypes],
    }),
    ...(options.revokeTokensOnSignout !== undefined && {
      revokeTokensOnSignout: options.revokeTokensOnSignout,
    }),
    ...(options.includeIdTokenInSilentSignout !== undefined && {
      includeIdTokenInSilentSignout: options.includeIdTokenInSilentSignout,
    }),
    ...(options.accessTokenExpiringNotificationTimeInSeconds !== undefined && {
      accessTokenExpiringNotificationTimeInSeconds:
        options.accessTokenExpiringNotificationTimeInSeconds,
    }),
    ...(options.maxSilentRenewTimeoutRetries !== undefined && {
      maxSilentRenewTimeoutRetries: options.maxSilentRenewTimeoutRetries,
    }),
    ...(options.omitScopeWhenRequesting !== undefined && {
      omitScopeWhenRequesting: options.omitScopeWhenRequesting,
    }),
    ...(options.clientAuthentication !== undefined && {
      client_authentication: options.clientAuthentication,
    }),
    ...(options.tokenEndpointAuthSigningAlg !== undefined && {
      token_endpoint_auth_signing_alg: options.tokenEndpointAuthSigningAlg,
    }),
    ...(options.revokeTokenAdditionalContentTypes !== undefined && {
      revokeTokenAdditionalContentTypes: [...options.revokeTokenAdditionalContentTypes],
    }),
  };

  return {
    authority,
    clientId,
    redirectUri,
    postLogoutRedirectUri,
    scope,
    metadataUrl,
    metadata,
    signingKeys,
    loadUserInfo: settings.loadUserInfo ?? false,
    automaticSilentRenew: options.automaticSilentRenew ?? false,
    monitorSession: settings.monitorSession ?? false,
    stateStore,
    userStore,
    signInMethod: options.signInMethod ?? "redirect",
    silentRedirectUri,
    extraQueryParams,
    extraTokenParams,
    extraHeaders,
    prompt: options.prompt,
    display: options.display,
    loginHint: options.loginHint,
    uiLocales: options.uiLocales,
    acrValues: options.acrValues,
    maxAge: options.maxAge,
    resource,
    userManagerSettings: settings,
  };
}
