import type { HttpServerRequest } from "effect/http";
import { Middleware, OnStage } from "@efkit/events";
import { Effect, Layer, Option, Redacted, Schema } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import { Headers, HttpServerRespondable, HttpServerResponse } from "effect/http";
import { Jwt, Jwks } from "effect/jose";
import type { HttpEventContext } from "../types/context.js";
import type { HttpJwtBearerOptions } from "../types/jwt-bearer.js";
import type { JwtBearerPolicyFailure, PreparedJwtBearerPolicy } from "./jwt-bearer-policy.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { prepareJwtBearerPolicy } from "./jwt-bearer-policy.js";

const crypto = Layer.provide(Signature.layerWebCrypto, SecureRandom.layerWebCrypto);
const Subject = Schema.Struct({ sub: Schema.NonEmptyString });
const requiredClaims = ["iss", "aud", "sub", "exp"] as const;
const bearer = /^bearer[ \t]+([A-Za-z0-9\-._~+/]+=*)$/i;
const maxCredentialLength = 8192;

class JwtBearerUnauthorizedError
  extends Schema.TaggedError<JwtBearerUnauthorizedError>()("JwtBearerUnauthorizedError", {
    message: Schema.String,
  })
  implements HttpServerRespondable.Respondable
{
  readonly [HttpServerRespondable.symbol] = () =>
    Effect.succeed(
      HttpServerResponse.empty({ status: 401, headers: { "www-authenticate": "Bearer" } }),
    );
}

function readCredential(request: HttpServerRequest.HttpServerRequest): string | undefined {
  const header = Option.getOrUndefined(Headers.get(request.headers, "authorization"));
  const credential = header === undefined ? undefined : bearer.exec(header.trim())?.[1];
  return credential !== undefined && credential.length <= maxCredentialLength
    ? credential
    : undefined;
}

function authorize(context: HttpEventContext, policy: PreparedJwtBearerPolicy) {
  const credential = readCredential(context.request);
  if (credential === undefined) {
    return Effect.fail(new JwtBearerUnauthorizedError({ message: "Unauthorized" }));
  }
  return Jwt.verifyWithKeySet(Subject, Redacted.make(credential), {
    issuer: policy.issuer,
    audience: policy.audience,
    algorithms: ["RS256"],
    requiredClaims,
  }).pipe(
    Effect.provideService(Jwks.Jwks, policy.jwks),
    Effect.catch(() => Effect.fail(new JwtBearerUnauthorizedError({ message: "Unauthorized" }))),
    Effect.andThen((verified) =>
      Effect.sync(() => context.store.set(policy.principal, { sub: verified.claims.sub })),
    ),
  );
}

@Middleware()
export class HttpJwtBearerMiddleware {
  // Filled only by a successful preparation, once per options object.
  readonly #prepared = new WeakMap<HttpJwtBearerOptions, PreparedJwtBearerPolicy>();

  @OnStage(HttpRequestLifecycle, "guard")
  verify(
    context: HttpEventContext,
    options: HttpJwtBearerOptions,
  ): Effect.Effect<void, JwtBearerUnauthorizedError | JwtBearerPolicyFailure> {
    return Effect.suspend(() => {
      const prepared = this.#prepared.get(options);
      return prepared === undefined
        ? prepareJwtBearerPolicy(options).pipe(
            Effect.tap((policy) => Effect.sync(() => this.#prepared.set(options, policy))),
            Effect.flatMap((policy) => authorize(context, policy)),
          )
        : authorize(context, prepared);
    }).pipe(Effect.provide(crypto));
  }
}
