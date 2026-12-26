import type { AuthErrorCode } from "./auth-error.js";
import { authError } from "./auth-error-factory.js";
import { AuthError } from "./auth-error.js";

/** Normalizes an auth failure while preserving an existing AuthError. */
export function asAuthError(code: AuthErrorCode, error: unknown) {
  return error instanceof AuthError ? error : authError(code, undefined, error);
}
