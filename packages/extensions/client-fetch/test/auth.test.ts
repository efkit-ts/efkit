import type { ModuleContext } from "@efkit/core";
import type { MiddlewareEntry } from "@efkit/events";
import type { HttpClient } from "effect/http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApplication } from "@efkit/app";
import { UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Duration, Effect, Redacted } from "effect";
import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import {
  OidcAuthMiddleware,
  StaticAuthMiddleware,
  TokenEndpointAuthMiddleware,
  fetchClient,
} from "../src/index.js";

type Handler = (request: IncomingMessage, response: ServerResponse, body: string) => void;

/** A real local HTTP server. `hits` counts requests by path. */
function serve(handler: Handler) {
  const hits = new Map<string, number>();
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ url: string; hits: Map<string, number>; close: () => Promise<void> }>(
          (resolve) => {
            const server = createServer((request, response) => {
              const path = new URL(request.url ?? "/", "http://x").pathname;
              hits.set(path, (hits.get(path) ?? 0) + 1);
              const chunks: Buffer[] = [];
              request.on("data", (chunk: Buffer) => chunks.push(chunk));
              request.on("end", () => handler(request, response, Buffer.concat(chunks).toString()));
            });
            server.listen(0, "127.0.0.1", () => {
              const { port } = server.address() as { port: number };
              resolve({
                url: `http://127.0.0.1:${port}`,
                hits,
                close: () =>
                  new Promise((done) => {
                    server.closeAllConnections();
                    server.close(() => done());
                  }),
              });
            });
          },
        ),
    ),
    ({ close }) => Effect.promise(close),
  );
}

const json = (response: ServerResponse, status: number, body: unknown, headers = {}) => {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify(body));
};

const Api = createToken<HttpClient.HttpClient>("api");

function clientOf(
  baseUrl: string,
  middleware: readonly MiddlewareEntry[],
  execute: (client: HttpClient.HttpClient) => Effect.Effect<unknown, unknown>,
) {
  @Module()
  @UseClient({ token: Api, client: fetchClient({ baseUrl }), middleware })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module.get(Api));
    }
  }
  return createApplication(Root);
}

const getJson = (client: HttpClient.HttpClient, path: string) =>
  Effect.flatMap(client.get(path), (response) =>
    Effect.map(response.json, (body) => [response.status, body] as const),
  );

describe("static credentials", () => {
  it("sends a bearer token, basic credentials and an API key, and a failing token stops the request", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const server = yield* serve((request, response) =>
            json(response, 200, {
              authorization: request.headers.authorization ?? null,
              key: request.headers["x-api-key"] ?? request.headers["x-token"] ?? null,
              url: request.url,
            }),
          );
          const through = Effect.fnUntraced(function* (parameters: object) {
            let result: readonly [number, unknown] | undefined;
            yield* clientOf(
              server.url,
              [{ middleware: StaticAuthMiddleware, parameters }],
              (client) =>
                Effect.map(getJson(client, "/me"), (value) => {
                  result = value;
                }),
            );
            return result!;
          });
          expect((yield* through({ scheme: "bearer", token: "t1" }))[1]).toMatchObject({
            authorization: "Bearer t1",
          });
          expect(
            (yield* through({ scheme: "bearer", token: Effect.succeed(Redacted.make("t2")) }))[1],
          ).toMatchObject({ authorization: "Bearer t2" });
          expect(
            (yield* through({ scheme: "basic", username: "Ada", password: "p:w" }))[1],
          ).toMatchObject({ authorization: `Basic ${btoa("Ada:p:w")}` });
          expect((yield* through({ scheme: "api-key", value: "k1" }))[1]).toMatchObject({
            key: "k1",
          });
          expect(
            (yield* through({ scheme: "api-key", name: "x-token", value: "k2" }))[1],
          ).toMatchObject({ key: "k2" });
          expect(
            (yield* through({ scheme: "api-key", name: "api_key", value: "k3", in: "query" }))[1],
          ).toMatchObject({ url: "/me?api_key=k3" });
          const before = server.hits.get("/me");
          yield* clientOf(
            server.url,
            [
              {
                middleware: StaticAuthMiddleware,
                parameters: { scheme: "bearer", token: Effect.fail("no token") },
              },
            ],
            (client) =>
              Effect.gen(function* () {
                const failed = yield* Effect.flip(getJson(client, "/me"));
                expect(failed).toBe("no token");
                expect(server.hits.get("/me")).toBe(before);
              }),
          );
        }),
      ),
    );
  });
});

describe("OAuth 2 and OpenID Connect", () => {
  /** One server: token endpoint, discovery document and a bearer-protected API. */
  const identity = (options: { expiresIn?: number; methods?: string[]; issuer?: string } = {}) => {
    let issued = 0;
    const forms: URLSearchParams[] = [];
    const authorizations: (string | undefined)[] = [];
    const server = serve((request, response, body) => {
      const origin = `http://${request.headers.host}`;
      if (request.url === "/.well-known/openid-configuration") {
        return json(response, 200, {
          issuer: options.issuer ?? origin,
          token_endpoint: `${origin}/token`,
          token_endpoint_auth_methods_supported: options.methods ?? ["client_secret_basic"],
          grant_types_supported: ["client_credentials", "refresh_token"],
        });
      }
      if (request.url === "/token") {
        forms.push(new URLSearchParams(body));
        authorizations.push(request.headers.authorization);
        issued++;
        return json(response, 200, {
          access_token: `token-${issued}`,
          token_type: "Bearer",
          expires_in: options.expiresIn ?? 3600,
          refresh_token: `refresh-${issued}`,
        });
      }
      return request.headers.authorization === `Bearer token-${issued}`
        ? json(response, 200, { token: issued })
        : json(response, 401, { error: "invalid_token" });
    });
    return { server, forms, authorizations };
  };
  const credentials = { clientId: "svc", clientSecret: "s3cret" } as const;

  it("requests a token with client credentials, caches it and shares one request", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: started, forms, authorizations } = identity();
          const server = yield* started;
          yield* clientOf(
            server.url,
            [
              {
                middleware: TokenEndpointAuthMiddleware,
                parameters: {
                  ...credentials,
                  tokenUrl: `${server.url}/token`,
                  scope: ["read", "write"],
                },
              },
            ],
            (client) =>
              Effect.gen(function* () {
                const results = yield* Effect.all(
                  Array.from({ length: 5 }, () => getJson(client, "/data")),
                  { concurrency: "unbounded" },
                );
                expect(results.map(([status]) => status)).toEqual([200, 200, 200, 200, 200]);
                yield* getJson(client, "/data");
                expect(server.hits.get("/token")).toBe(1);
                expect(Object.fromEntries(forms[0]!)).toEqual({
                  grant_type: "client_credentials",
                  scope: "read write",
                });
                expect(authorizations[0]).toBe(`Basic ${btoa("svc:s3cret")}`);
              }),
          );
        }),
      ),
    );
  });

  it("can send the secret in the body, and renews a token that nears expiry", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: started, forms, authorizations } = identity({ expiresIn: 2 });
          const server = yield* started;
          yield* clientOf(
            server.url,
            [
              {
                middleware: TokenEndpointAuthMiddleware,
                parameters: {
                  ...credentials,
                  tokenUrl: `${server.url}/token`,
                  clientAuth: "post",
                  expirySkew: Duration.seconds(1),
                },
              },
            ],
            (client) =>
              Effect.gen(function* () {
                expect((yield* getJson(client, "/data"))[1]).toEqual({ token: 1 });
                expect(Object.fromEntries(forms[0]!)).toMatchObject({
                  client_id: "svc",
                  client_secret: "s3cret",
                });
                expect(authorizations[0]).toBeUndefined();
                yield* Effect.sleep("1100 millis");
                expect((yield* getJson(client, "/data"))[1]).toEqual({ token: 2 });
                expect(server.hits.get("/token")).toBe(2);
              }),
          );
        }),
      ),
    );
  });

  it("drops a token the API rejects, so the next request gets a new one", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: started } = identity();
          const server = yield* started;
          const parameters = { ...credentials, tokenUrl: `${server.url}/token` };
          yield* clientOf(
            server.url,
            [{ middleware: TokenEndpointAuthMiddleware, parameters }],
            (client) =>
              Effect.gen(function* () {
                expect((yield* getJson(client, "/data"))[0]).toBe(200);
                // Another token is issued out of band, which revokes token-1 at the API.
                yield* Effect.promise(() => fetch(`${server.url}/token`, { method: "POST" }));
                expect((yield* getJson(client, "/data"))[0]).toBe(401);
                expect(yield* getJson(client, "/data")).toEqual([200, { token: 3 }]);
              }),
          );
        }),
      ),
    );
  });

  it("uses the refresh_token grant and keeps the rotated refresh token", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: started, forms } = identity({ expiresIn: 0 });
          const server = yield* started;
          yield* clientOf(
            server.url,
            [
              {
                middleware: TokenEndpointAuthMiddleware,
                parameters: {
                  ...credentials,
                  tokenUrl: `${server.url}/token`,
                  grant: "refresh_token",
                  refreshToken: "refresh-0",
                },
              },
            ],
            (client) =>
              Effect.gen(function* () {
                yield* getJson(client, "/data");
                yield* getJson(client, "/data");
                expect(forms.map((form) => form.get("refresh_token"))).toEqual([
                  "refresh-0",
                  "refresh-1",
                ]);
                expect(forms[0]!.get("grant_type")).toBe("refresh_token");
              }),
          );
        }),
      ),
    );
  });

  it("rejects the deprecated password grant without calling the server", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: started } = identity();
          const server = yield* started;
          yield* clientOf(
            server.url,
            [
              {
                middleware: TokenEndpointAuthMiddleware,
                parameters: { ...credentials, tokenUrl: `${server.url}/token`, grant: "password" },
              },
            ],
            (client) =>
              Effect.gen(function* () {
                const failure = yield* Effect.flip(client.get("/data"));
                expect(String(failure)).toContain("deprecated");
                expect(server.hits.get("/token")).toBeUndefined();
              }),
          );
        }),
      ),
    );
  });

  it("discovers the token endpoint once, then behaves like the token endpoint", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: started, authorizations } = identity({ expiresIn: 0 });
          const server = yield* started;
          yield* clientOf(
            server.url,
            [
              {
                middleware: OidcAuthMiddleware,
                parameters: { ...credentials, issuer: server.url },
              },
            ],
            (client) =>
              Effect.gen(function* () {
                expect((yield* getJson(client, "/data"))[0]).toBe(200);
                expect((yield* getJson(client, "/data"))[0]).toBe(200);
                expect(server.hits.get("/.well-known/openid-configuration")).toBe(1);
                expect(server.hits.get("/token")).toBe(2);
                expect(authorizations[0]).toBe(`Basic ${btoa("svc:s3cret")}`);
              }),
          );
        }),
      ),
    );
  });

  it("uses the client authentication the issuer supports and checks the issuer", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { server: postOnly, authorizations } = identity({
            methods: ["client_secret_post"],
          });
          const post = yield* postOnly;
          yield* clientOf(
            post.url,
            [{ middleware: OidcAuthMiddleware, parameters: { ...credentials, issuer: post.url } }],
            (client) =>
              Effect.gen(function* () {
                yield* getJson(client, "/data");
                expect(authorizations[0]).toBeUndefined();
              }),
          );
          const { server: imposter } = identity({ issuer: "https://elsewhere.example" });
          const bad = yield* imposter;
          yield* clientOf(
            bad.url,
            [{ middleware: OidcAuthMiddleware, parameters: { ...credentials, issuer: bad.url } }],
            (mismatched) =>
              Effect.gen(function* () {
                expect(String(yield* Effect.flip(mismatched.get("/data")))).toContain(
                  "issuer mismatch",
                );
              }),
          );
          const { server: jwtOnly } = identity({ methods: ["private_key_jwt"] });
          const unsupported = yield* jwtOnly;
          yield* clientOf(
            unsupported.url,
            [
              {
                middleware: OidcAuthMiddleware,
                parameters: { ...credentials, issuer: unsupported.url },
              },
            ],
            (jwt) =>
              Effect.gen(function* () {
                expect(String(yield* Effect.flip(jwt.get("/data")))).toContain(
                  "no supported client",
                );
                expect(unsupported.hits.get("/token")).toBeUndefined();
              }),
          );
        }),
      ),
    );
  });
});
