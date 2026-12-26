import type { ResolvedAuthOptions } from "./auth-options.js";
import type { SignInOptions } from "./types.js";
import { authParams } from "./auth-params.js";
import { compactDefined } from "./compact-defined.js";

/** Maps resolved options and per-call overrides to sign-in request arguments. */
export function signInArgs(
  options: ResolvedAuthOptions,
  call: SignInOptions | undefined,
  returnTo: string | undefined,
): Record<string, unknown> {
  const resource = call?.resource ?? options.resource;
  const fields = compactDefined({
    prompt: call?.prompt ?? options.prompt,
    display: call?.display ?? options.display,
    login_hint: call?.loginHint ?? options.loginHint,
    ui_locales: call?.uiLocales ?? options.uiLocales,
    acr_values: call?.acrValues ?? options.acrValues,
    resource:
      resource === undefined ? undefined : Array.isArray(resource) ? [...resource] : resource,
    max_age: call?.maxAge ?? options.maxAge,
    extraQueryParams: authParams.merge(options.extraQueryParams, call?.extraQueryParams),
    extraTokenParams: authParams.merge(options.extraTokenParams, call?.extraTokenParams),
  });
  return returnTo === undefined ? fields : { state: { returnTo }, ...fields };
}
