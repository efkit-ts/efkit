import type { ExtraHeader, OidcMetadata, SigningKey, UserManagerSettings } from "oidc-client-ts";
import type { StateStore } from "../store/types.js";
import type { AuthOptions } from "./types.js";
import { authOptionsInputs } from "./auth-options-inputs.js";
import { compactDefined } from "./compact-defined.js";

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

export type ResolvedAuthFields = Omit<ResolvedAuthOptions, "userManagerSettings">;

/** Maps resolved browser options onto the `UserManager` settings shape. */
export function buildUserManagerSettings(
  options: AuthOptions,
  origin: string,
  resolved: ResolvedAuthFields,
  metadataSeed: Partial<OidcMetadata> | undefined,
): UserManagerSettings {
  const filterProtocolClaims =
    options.filterProtocolClaims === undefined
      ? undefined
      : typeof options.filterProtocolClaims === "boolean"
        ? options.filterProtocolClaims
        : [...options.filterProtocolClaims];
  const settings: UserManagerSettings = {
    authority: resolved.authority,
    client_id: resolved.clientId,
    redirect_uri: resolved.redirectUri,
    post_logout_redirect_uri: resolved.postLogoutRedirectUri,
    silent_redirect_uri: resolved.silentRedirectUri,
    response_type: "code",
    scope: resolved.scope,
    metadataUrl: resolved.metadataUrl,
    disablePKCE: false,
    loadUserInfo: resolved.loadUserInfo,
    automaticSilentRenew: false,
    monitorSession: resolved.monitorSession,
    stateStore: resolved.stateStore,
    userStore: resolved.userStore,
  };
  const copyKeys = [
    ["prompt", "prompt"],
    ["display", "display"],
    ["requestTimeoutInSeconds", "requestTimeoutInSeconds"],
    ["fetchRequestCredentials", "fetchRequestCredentials"],
    ["refreshTokenAllowedScope", "refreshTokenAllowedScope"],
    ["staleStateAgeInSeconds", "staleStateAgeInSeconds"],
    ["popupWindowFeatures", "popupWindowFeatures"],
    ["popupWindowTarget", "popupWindowTarget"],
    ["redirectMethod", "redirectMethod"],
    ["redirectTarget", "redirectTarget"],
    ["iframeNotifyParentOrigin", "iframeNotifyParentOrigin"],
    ["iframeScriptOrigin", "iframeScriptOrigin"],
    ["silentRequestTimeoutInSeconds", "silentRequestTimeoutInSeconds"],
    ["validateSubOnSilentRenew", "validateSubOnSilentRenew"],
    ["includeIdTokenInSilentRenew", "includeIdTokenInSilentRenew"],
    ["monitorAnonymousSession", "monitorAnonymousSession"],
    ["checkSessionIntervalInSeconds", "checkSessionIntervalInSeconds"],
    ["stopCheckSessionOnError", "stopCheckSessionOnError"],
    ["revokeTokensOnSignout", "revokeTokensOnSignout"],
    ["includeIdTokenInSilentSignout", "includeIdTokenInSilentSignout"],
    [
      "accessTokenExpiringNotificationTimeInSeconds",
      "accessTokenExpiringNotificationTimeInSeconds",
    ],
    ["maxSilentRenewTimeoutRetries", "maxSilentRenewTimeoutRetries"],
    ["omitScopeWhenRequesting", "omitScopeWhenRequesting"],
    ["login_hint", "loginHint"],
    ["ui_locales", "uiLocales"],
    ["acr_values", "acrValues"],
    ["max_age", "maxAge"],
    ["client_authentication", "clientAuthentication"],
    ["token_endpoint_auth_signing_alg", "tokenEndpointAuthSigningAlg"],
  ] as const satisfies readonly (readonly [
    keyof UserManagerSettings | "login_hint",
    keyof AuthOptions,
  ])[];
  const optional: Partial<Record<keyof UserManagerSettings | "login_hint", unknown>> = {
    metadata: resolved.metadata,
    metadataSeed,
    signingKeys: resolved.signingKeys,
    resource: resolved.resource,
    extraQueryParams: resolved.extraQueryParams,
    extraTokenParams: resolved.extraTokenParams,
    extraHeaders: resolved.extraHeaders,
    filterProtocolClaims,
    mergeClaimsStrategy:
      options.mergeClaimsStrategy === undefined
        ? undefined
        : { array: options.mergeClaimsStrategy.array },
    popup_redirect_uri:
      options.popupRedirectUri === undefined
        ? undefined
        : authOptionsInputs.resolveUrl(options.popupRedirectUri, origin, "popupRedirectUri"),
    popup_post_logout_redirect_uri:
      options.popupPostLogoutRedirectUri === undefined
        ? undefined
        : authOptionsInputs.resolveUrl(
            options.popupPostLogoutRedirectUri,
            origin,
            "popupPostLogoutRedirectUri",
          ),
    revokeTokenTypes:
      options.revokeTokenTypes === undefined ? undefined : [...options.revokeTokenTypes],
    revokeTokenAdditionalContentTypes:
      options.revokeTokenAdditionalContentTypes === undefined
        ? undefined
        : [...options.revokeTokenAdditionalContentTypes],
  };
  const target = settings as unknown as Record<string, unknown>;
  for (const [targetKey, sourceKey] of copyKeys) {
    const value = options[sourceKey];
    if (value !== undefined) {
      target[targetKey] = value;
    }
  }
  Object.assign(target, compactDefined(optional));
  return settings;
}
