import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import { Middleware, OnStage } from "@efkit/events";
import * as Effect from "effect/Effect";
import * as Headers from "effect/http/Headers";
import * as HttpServerRespondable from "effect/http/HttpServerRespondable";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type { HttpEventContext } from "../types/context.js";
import type { HttpJwtBearerOptions } from "../types/jwt-bearer.js";
import type { JwtBearerPolicyFailure, PreparedJwtBearerPolicy } from "./jwt-bearer-policy.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { prepareJwtBearerPolicy } from "./jwt-bearer-policy.js";

function loadCrypto() {
  return import("effect/crypto").then(({ SecureRandom, Signature }) =>
    Layer.provide(Signature.layerWebCrypto, SecureRandom.layerWebCrypto),
  );
}
let cryptoPromise: ReturnType<typeof loadCrypto> | undefined;
let loadedCrypto: Awaited<ReturnType<typeof loadCrypto>> | undefined;
function cryptoLayer() {
  return (cryptoPromise ??= loadCrypto());
}
type JoseModule = typeof import("effect/jose");
let loadedJose: JoseModule | undefined;
const Subject = Schema.Struct({ sub: Schema.NonEmptyString });
const requiredClaims = ["iss", "aud", "sub", "exp"] as const;
const bearer = /^bearer[ \t]+([A-Z0-9\-._~+/]+=*)$/i;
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

function verifyCredential(
  jose: JoseModule,
  context: HttpEventContext,
  policy: PreparedJwtBearerPolicy,
  credential: string,
) {
  const { Jwt, Jwks } = jose;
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

function authorize(context: HttpEventContext, policy: PreparedJwtBearerPolicy) {
  const credential = readCredential(context.request);
  if (credential === undefined) {
    return Effect.fail(new JwtBearerUnauthorizedError({ message: "Unauthorized" }));
  }
  if (loadedJose !== undefined) {
    return verifyCredential(loadedJose, context, policy, credential);
  }
  return Effect.flatMap(
    Effect.promise(() => import("effect/jose")),
    (jose) => {
      loadedJose = jose;
      return verifyCredential(jose, context, policy, credential);
    },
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
    const run = Effect.suspend(() => {
      const prepared = this.#prepared.get(options);
      return prepared === undefined
        ? prepareJwtBearerPolicy(options).pipe(
            Effect.tap((policy) => Effect.sync(() => this.#prepared.set(options, policy))),
            Effect.flatMap((policy) => authorize(context, policy)),
          )
        : authorize(context, prepared);
    });
    if (loadedCrypto !== undefined) {
      return Effect.provide(run, loadedCrypto);
    }
    return Effect.flatMap(Effect.promise(cryptoLayer), (crypto) => {
      loadedCrypto = crypto;
      return Effect.provide(run, crypto);
    });
  }
}
