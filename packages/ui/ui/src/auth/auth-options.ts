import type { AuthOptions } from "./types.js";
import { authError } from "./auth-error-factory.js";
import { authOptionsInputs } from "./auth-options-inputs.js";
import {
  buildUserManagerSettings,
  type ResolvedAuthFields,
  type ResolvedAuthOptions,
} from "./auth-options-settings.js";

export type { ResolvedAuthOptions } from "./auth-options-settings.js";

function validateOptionFlags(options: AuthOptions): void {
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
}

/** Resolves `AuthOptions` against the browser location and validates every rejected setting. */
export function resolveAuthOptions(options: AuthOptions = {}): ResolvedAuthOptions {
  const current = new URL(window.location.href);
  const origin = current.origin;
  const pathname = current.pathname.startsWith("/") ? current.pathname : `/${current.pathname}`;
  validateOptionFlags(options);

  const { metadata, metadataIssuer, metadataSeed } = authOptionsInputs.resolveMetadata(
    options,
    origin,
  );
  const signingKeys = authOptionsInputs.signingKeysOf(options.signingKeys);
  const authority =
    options.authority !== undefined
      ? authOptionsInputs.normalizeAuthority(options.authority, origin)
      : (metadataIssuer ?? authOptionsInputs.trimTrailingSlashes(origin));
  if (metadata !== undefined) {
    authOptionsInputs.validateSuppliedMetadata(
      metadata,
      authority,
      signingKeys !== undefined,
      origin,
    );
  }

  const clientId = options.clientId ?? origin;
  const redirectUri =
    options.redirectUri !== undefined
      ? authOptionsInputs.resolveUrl(options.redirectUri, origin, "redirectUri")
      : `${origin}${pathname}`;
  const postLogoutRedirectUri =
    options.postLogoutRedirectUri !== undefined
      ? authOptionsInputs.resolveUrl(options.postLogoutRedirectUri, origin, "postLogoutRedirectUri")
      : origin;
  const silentRedirectUri =
    options.silentRedirectUri !== undefined
      ? authOptionsInputs.resolveUrl(options.silentRedirectUri, origin, "silentRedirectUri")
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
        ? authOptionsInputs.resolveUrl(options.metadataUrl, origin, "metadataUrl")
        : `${authority}/.well-known/openid-configuration`;

  const extraQueryParams = authOptionsInputs.queryParams(
    options.extraQueryParams,
    "extraQueryParams",
  );
  const extraTokenParams = authOptionsInputs.tokenParams(
    options.extraTokenParams,
    "extraTokenParams",
  );
  const extraHeaders = authOptionsInputs.headers(options.extraHeaders);
  const { stateStore, userStore } = authOptionsInputs.resolveStores(options);
  const resource =
    options.resource === undefined
      ? undefined
      : typeof options.resource === "string"
        ? options.resource
        : [...options.resource];
  const loadUserInfo = options.loadUserInfo ?? false;
  const monitorSession = options.monitorSession ?? false;

  const resolved: ResolvedAuthFields = {
    authority,
    clientId,
    redirectUri,
    postLogoutRedirectUri,
    scope,
    metadataUrl,
    metadata,
    signingKeys,
    loadUserInfo,
    automaticSilentRenew: options.automaticSilentRenew ?? false,
    monitorSession,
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
  };
  const userManagerSettings = buildUserManagerSettings(options, origin, resolved, metadataSeed);
  return { ...resolved, userManagerSettings };
}
