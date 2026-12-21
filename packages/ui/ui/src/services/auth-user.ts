import type { User } from "oidc-client-ts";
import type { AuthUser } from "../types/auth.js";

/** Projects an oidc-client-ts User into the token-free state shape components render. */
export function projectAuthUser(user: User): AuthUser {
  const profile: Record<string, unknown> = { ...user.profile };
  delete profile.access_token;
  delete profile.refresh_token;
  delete profile.id_token;
  const rawScopes = (user as { readonly scopes?: unknown }).scopes;
  const scopes = Array.isArray(rawScopes)
    ? rawScopes.filter((scope): scope is string => typeof scope === "string")
    : typeof user.scope === "string"
      ? user.scope.split(/\s+/).filter((scope) => scope.length > 0)
      : [];
  const sub = typeof profile.sub === "string" ? profile.sub : "";
  return {
    sub,
    profile,
    scopes,
    ...(typeof user.expires_at === "number" && { expiresAt: user.expires_at }),
  };
}
