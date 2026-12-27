import { Schema } from "effect";

/** The stable failure codes an auth action reports. */
export type AuthErrorCode =
  | "config"
  | "unavailable"
  | "discovery"
  | "callback"
  | "signin"
  | "signout"
  | "renew"
  | "disposed";

/** A browser OIDC action failure: its code, message, optional cause and provider details. */
export class AuthError extends Schema.TaggedError<AuthError>()("AuthError", {
  code: Schema.Literals([
    "config",
    "unavailable",
    "discovery",
    "callback",
    "signin",
    "signout",
    "renew",
    "disposed",
  ]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
  details: Schema.optional(Schema.Unknown),
}) {}
