export { createAuth } from "./services/auth.js";
export { authHeaders } from "./services/auth-headers.js";
export { storageStore } from "./services/storage-store.js";
export { AuthError } from "./errors/auth-error.js";
export type { AuthErrorCode } from "./errors/auth-error.js";
export type { StorageLike, StorageStoreOptions } from "./services/storage-store.js";
export type {
  AuthCallbackResult,
  AuthContext,
  AuthEffect,
  AuthMetadata,
  AuthMetadataInput,
  AuthOptions,
  AuthState,
  AuthUser,
  SignInOptions,
  SignOutOptions,
} from "./types/auth.js";
export type { StateStore } from "./types/store.js";
