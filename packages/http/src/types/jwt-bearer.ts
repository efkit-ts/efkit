import type { Token } from "@effex/core/contracts";
import type { Jwk } from "effect/jose";

/** The trusted verification policy of one `HttpJwtBearerMiddleware` attachment. */
export interface HttpJwtBearerOptions {
  /** Local RSA public keys for RS256, each carrying a unique, nonempty `kid`. */
  readonly keys: readonly Jwk.PublicJwk[];
  /** The only accepted `iss` claim. */
  readonly issuer: string;
  /** An audience the token's `aud` claim must contain. */
  readonly audience: string;
  /** The store token that receives the verified `{ sub }`. */
  readonly principal: Token<{ readonly sub: string }>;
}
