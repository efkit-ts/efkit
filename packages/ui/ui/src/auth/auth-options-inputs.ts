import type { ExtraHeader, OidcMetadata, SigningKey } from "oidc-client-ts";
import type { StateStore } from "../store/types.js";
import type { AuthOptions } from "./types.js";
import { storageStore, type StorageLike } from "../store/storage-store.js";
import { authError } from "./auth-error-factory.js";
import { authParams } from "./auth-params.js";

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
  authParams.validate(value, label);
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

/** Input validation and normalization shared by auth option resolution. */
export const authOptionsInputs = {
  isRecord,
  resolveUrl,
  trimTrailingSlashes,
  normalizeAuthority,
  mapMetadata,
  validateSuppliedMetadata,
  queryParams,
  tokenParams,
  headers,
  signingKeysOf,
  resolveMetadata,
  resolveStores,
} as const;
