import { UserManager, type OidcMetadata, type User } from "oidc-client-ts";
import type { ResolvedAuthOptions } from "./auth-options.js";
import { AuthError } from "../errors/auth-error.js";
import { authError } from "./auth-error.js";

/** The store-facing callbacks `createAuth` gives the manager. */
export interface AuthManagerHandlers {
  onUserLoaded(user: User): void;
  onUserUnloaded(): void;
  onSilentRenewError(error: Error): void;
}

/** The UserManager lifecycle wrapper: discovery, metadata validation and listener cleanup. */
export interface AuthManager {
  readonly options: ResolvedAuthOptions;
  readonly userManager: UserManager;
  discover(): Promise<void>;
  getMetadata(): Promise<Partial<OidcMetadata>>;
  dispose(): void;
}

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function isEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function validateDiscoveredMetadata(
  metadata: Partial<OidcMetadata>,
  authority: string,
  hasSigningKeys: boolean,
): void {
  if (typeof metadata.issuer !== "string" || metadata.issuer.trim().length === 0) {
    throw authError("discovery", "Provider metadata is missing issuer");
  }
  let issuer: string;
  try {
    issuer = trimTrailingSlashes(new URL(metadata.issuer).toString());
  } catch {
    throw authError("discovery", "Provider metadata issuer is not a valid URL");
  }
  if (issuer !== authority) {
    throw authError("discovery", "Provider metadata issuer does not match authority");
  }
  if (!isEndpoint(metadata.authorization_endpoint)) {
    throw authError("discovery", "Provider metadata is missing authorization_endpoint");
  }
  if (!isEndpoint(metadata.token_endpoint)) {
    throw authError("discovery", "Provider metadata is missing token_endpoint");
  }
  if (!hasSigningKeys && !isEndpoint(metadata.jwks_uri)) {
    throw authError("discovery", "Provider metadata is missing jwks_uri");
  }
}

/** Creates the one `UserManager` of a context, wires its events and owns its cleanup. */
export function createAuthManager(
  options: ResolvedAuthOptions,
  handlers: AuthManagerHandlers,
): AuthManager {
  const manager = new UserManager(options.userManagerSettings);
  let disposed = false;

  const metadataService = manager.metadataService;
  const originalGetMetadata = metadataService.getMetadata.bind(metadataService);
  metadataService.getMetadata = async () => {
    let metadata: Partial<OidcMetadata>;
    try {
      metadata = await originalGetMetadata();
    } catch (error) {
      throw error instanceof AuthError ? error : authError("discovery", undefined, error);
    }
    validateDiscoveredMetadata(metadata, options.authority, options.signingKeys !== undefined);
    return metadata;
  };

  const onUserLoaded = (user: User) => {
    if (!disposed) {
      handlers.onUserLoaded(user);
    }
  };
  const onUserUnloaded = () => {
    if (!disposed) {
      handlers.onUserUnloaded();
    }
  };
  const onSilentRenewError = (error: Error) => {
    if (!disposed) {
      handlers.onSilentRenewError(error);
    }
  };
  const onAccessTokenExpiring = () => {};
  const onAccessTokenExpired = () => {};

  const offLoaded = manager.events.addUserLoaded(onUserLoaded);
  const offUnloaded = manager.events.addUserUnloaded(onUserUnloaded);
  const offSilent = manager.events.addSilentRenewError(onSilentRenewError);
  const offExpiring = manager.events.addAccessTokenExpiring(onAccessTokenExpiring);
  const offExpired = manager.events.addAccessTokenExpired(onAccessTokenExpired);

  if (options.automaticSilentRenew) {
    manager.startSilentRenew();
  }

  const getMetadata = async (): Promise<Partial<OidcMetadata>> => {
    try {
      return await manager.metadataService.getMetadata();
    } catch (error) {
      throw error instanceof AuthError ? error : authError("discovery", undefined, error);
    }
  };

  const discover = async (): Promise<void> => {
    await getMetadata();
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    manager.stopSilentRenew();
    if (typeof offLoaded === "function") {
      offLoaded();
    }
    if (typeof offUnloaded === "function") {
      offUnloaded();
    }
    if (typeof offSilent === "function") {
      offSilent();
    }
    if (typeof offExpiring === "function") {
      offExpiring();
    }
    if (typeof offExpired === "function") {
      offExpired();
    }
    if (typeof manager.events.removeUserLoaded === "function") {
      manager.events.removeUserLoaded(onUserLoaded);
    }
    if (typeof manager.events.removeUserUnloaded === "function") {
      manager.events.removeUserUnloaded(onUserUnloaded);
    }
    if (typeof manager.events.removeSilentRenewError === "function") {
      manager.events.removeSilentRenewError(onSilentRenewError);
    }
    if (typeof manager.events.removeAccessTokenExpiring === "function") {
      manager.events.removeAccessTokenExpiring(onAccessTokenExpiring);
    }
    if (typeof manager.events.removeAccessTokenExpired === "function") {
      manager.events.removeAccessTokenExpired(onAccessTokenExpired);
    }
  };

  return { options, userManager: manager, discover, getMetadata, dispose };
}
