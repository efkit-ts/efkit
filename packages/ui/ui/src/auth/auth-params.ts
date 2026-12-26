import { authError } from "./auth-error-factory.js";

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

function validate(
  params: Readonly<Record<string, string | number | boolean>> | undefined,
  label: string,
): void {
  if (params === undefined) {
    return;
  }
  for (const key of Object.keys(params)) {
    if (RESERVED_QUERY_PARAMS.has(key)) {
      throw authError("config", `${label} must not contain reserved parameter ${key}`);
    }
  }
}

function merge<T extends object>(
  base: Readonly<T> | undefined,
  call: Readonly<T> | undefined,
): T | undefined {
  if (base === undefined && call === undefined) {
    return undefined;
  }
  return { ...base, ...call } as T;
}

/** Validation and merging shared by resolved auth options and per-call overrides. */
export const authParams = { validate, merge } as const;
