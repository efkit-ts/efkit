import { AuthError, type AuthErrorCode } from "../errors/auth-error.js";

function isProviderError(error: unknown): error is {
  readonly error: string;
  readonly error_description?: unknown;
  readonly error_uri?: unknown;
  readonly state?: unknown;
  readonly session_state?: unknown;
  readonly url_state?: unknown;
} {
  return (
    typeof error === "object" &&
    error !== null &&
    "error" in error &&
    typeof (error as { readonly error?: unknown }).error === "string"
  );
}

function providerDetails(error: unknown): Record<string, unknown> | undefined {
  if (!isProviderError(error)) {
    return undefined;
  }
  const details: Record<string, unknown> = { error: error.error };
  if (typeof error.error_description === "string") {
    details.errorDescription = error.error_description;
    details.error_description = error.error_description;
  }
  if (typeof error.error_uri === "string") {
    details.errorUri = error.error_uri;
    details.error_uri = error.error_uri;
  }
  if (typeof error.state === "string") {
    details.state = error.state;
  }
  if (typeof error.session_state === "string") {
    details.sessionState = error.session_state;
    details.session_state = error.session_state;
  }
  if (typeof error.url_state === "string") {
    details.urlState = error.url_state;
  }
  return details;
}

function messageOf(error: unknown): string {
  if (isProviderError(error)) {
    if (typeof error.error_description === "string" && error.error_description.length > 0) {
      return error.error_description;
    }
    return error.error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "Auth action failed";
}

/** Builds an `AuthError`, preserving provider error details when the cause carries them. */
export function authError(
  code: AuthErrorCode,
  message?: string,
  cause?: unknown,
  details?: unknown,
): AuthError {
  const derivedDetails = details ?? providerDetails(cause);
  return new AuthError({
    code,
    message: message ?? messageOf(cause),
    ...(cause !== undefined && { cause }),
    ...(derivedDetails !== undefined && { details: derivedDetails }),
  });
}
