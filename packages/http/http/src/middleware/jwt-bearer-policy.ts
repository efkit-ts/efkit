import type { Jwk, Jwks } from "effect/jose";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import type { HttpJwtBearerOptions } from "../types/jwt-bearer.js";

/** An RSA public key whose `kid` and metadata allow RS256 verification. */
type SigningKey = Extract<Jwk.PublicJwk, { readonly kty: "RSA" }> & { readonly kid: string };

/** A validated policy with the local key set that serves it. */
export interface PreparedJwtBearerPolicy {
  readonly jwks: Jwks.Jwks["Service"];
  readonly issuer: string;
  readonly audience: string;
  readonly principal: HttpJwtBearerOptions["principal"];
}

// Carries no fields: the failure must not describe the rejected policy.
class InvalidJwtBearerPolicyError extends Schema.TaggedError<InvalidJwtBearerPolicyError>()(
  "InvalidJwtBearerPolicyError",
  {},
) {}

// A type alias keeps the class private while the middleware's declaration can still name it.
export type JwtBearerPolicyFailure = InvalidJwtBearerPolicyError;

function isSigningKey(jwk: Jwk.PublicJwk): jwk is SigningKey {
  return (
    jwk.kty === "RSA" &&
    typeof jwk.kid === "string" &&
    jwk.kid !== "" &&
    (jwk.alg === undefined || jwk.alg === "RS256") &&
    (jwk.use === undefined || jwk.use === "sig") &&
    (jwk.key_ops === undefined || jwk.key_ops.includes("verify"))
  );
}

function hasUniqueKids(keys: ReadonlyArray<SigningKey>): boolean {
  return new Set(keys.map((key) => key.kid)).size === keys.length;
}

function isToken(value: unknown): value is HttpJwtBearerOptions["principal"] {
  return Predicate.isSymbol(value) || Predicate.isObjectKeyword(value);
}

const rejectPolicy = () => Effect.fail(new InvalidJwtBearerPolicyError({}));

/** Validates a trusted policy and resolves each of its keys for RS256 before any token is read. */
export const prepareJwtBearerPolicy = Effect.fnUntraced(function* (
  options: HttpJwtBearerOptions,
): Effect.fn.Return<PreparedJwtBearerPolicy, InvalidJwtBearerPolicyError> {
  const { Jwk, Jwks } = yield* Effect.promise(() => import("effect/jose"));
  const Policy = Schema.Struct({
    keys: Schema.NonEmptyArray(
      Jwk.PublicJwk.pipe(
        Schema.refine(isSigningKey, { expected: "an RSA public key with a kid usable for RS256" }),
      ),
    ).check(Schema.makeFilter(hasUniqueKids, { expected: "keys with unique kids" })),
    issuer: Schema.NonEmptyString,
    audience: Schema.NonEmptyString,
    principal: Schema.declare(isToken, { identifier: "Token" }),
  });
  const policy = yield* Schema.decodeUnknownEffect(Policy)(options).pipe(
    Effect.catch(rejectPolicy),
  );
  const jwks = yield* Jwks.makeLocal({ keys: policy.keys });
  for (const key of policy.keys) {
    yield* jwks.resolve({ algorithm: "RS256", kid: key.kid }).pipe(Effect.catch(rejectPolicy));
  }
  return {
    jwks,
    issuer: policy.issuer,
    audience: policy.audience,
    principal: policy.principal,
  };
});
