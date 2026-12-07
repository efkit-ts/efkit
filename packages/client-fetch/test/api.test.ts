import type { ModuleContext } from "@efkit/core";
import type { MiddlewareEntry } from "@efkit/events";
import type { HttpClientError, HttpClientResponse } from "effect/http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Effect } from "effect";
import { createServer } from "node:http";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { FetchApi, FetchCallContext } from "../src/index.js";
import type { Paths } from "./generated/orders.js";
import { ApiError, StaticAuthMiddleware, fetchApi } from "../src/index.js";

type Orders = FetchApi<Paths>;

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: string;
}

const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

/** A real HTTP server that implements the spec in `orders.openapi.yaml`. */
function ordersServer() {
  const seen: Seen[] = [];
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ url: string; seen: Seen[]; close: () => Promise<void> }>((resolve) => {
          const server = createServer((request, response) => {
            const chunks: Buffer[] = [];
            request.on("data", (chunk: Buffer) => chunks.push(chunk));
            request.on("end", () => {
              const body = Buffer.concat(chunks).toString();
              const { method = "GET", url = "/", headers } = request;
              seen.push({ method, url, headers, body });
              const id = /^\/orders\/([^/?]+)/.exec(url)?.[1];
              if (id === undefined) {
                if (method === "POST") {
                  const order = JSON.parse(body) as { item: string; quantity: number };
                  return order.quantity < 1
                    ? json(response, 422, { title: "quantity must be positive" })
                    : json(response, 201, { id: "7", ...order });
                }
                return json(response, 200, [{ id: "1", item: "tea", quantity: 2 }]);
              }
              if (method === "DELETE") {
                response.writeHead(204);
                return response.end();
              }
              if (id === "missing") {
                return json(response, 404, { title: "no such order" });
              }
              const patch = body === "" ? {} : (JSON.parse(body) as { quantity?: number });
              json(response, 200, {
                id: decodeURIComponent(id),
                item: "tea",
                quantity: patch.quantity ?? 1,
              });
            });
          });
          server.listen(0, "127.0.0.1", () => {
            const { port } = server.address() as { port: number };
            resolve({
              url: `http://127.0.0.1:${port}`,
              seen,
              close: () =>
                new Promise((done) => {
                  server.closeAllConnections();
                  server.close(() => done());
                }),
            });
          });
        }),
    ),
    ({ close }) => Effect.promise(close),
  );
}

const Api = createToken<Orders>("orders-api");

function clientOf(
  baseUrl: string,
  execute: (api: Orders) => Effect.Effect<unknown, unknown>,
  middleware?: readonly MiddlewareEntry[],
) {
  @Module()
  @UseClient({
    token: Api,
    client: fetchApi<Paths>({ baseUrl }),
    ...(middleware ? { middleware } : {}),
  })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module.get(Api));
    }
  }
  return createApplication(Root);
}

describe("typed OpenAPI client", () => {
  it("is typed by the generated paths: parameters, bodies, results and declared errors", () => {
    type Order = { id: string; item: string; quantity: number };
    expectTypeOf<Orders["get"]>().toBeFunction();
    expectTypeOf<ApiError["_tag"]>().toEqualTypeOf<"ApiError">();
    expectTypeOf<ApiError["status"]>().toEqualTypeOf<number>();
    expectTypeOf<ApiError["body"]>().toEqualTypeOf<unknown>();
    expectTypeOf<ApiError["response"]>().toEqualTypeOf<HttpClientResponse.HttpClientResponse>();
    // Type-checked, never called.
    const calls = (api: Orders) => {
      const order = api.get("/orders/{id}", { id: "1" });
      expectTypeOf(order).toEqualTypeOf<
        Effect.Effect<
          Order,
          | HttpClientError.HttpClientError
          | (ApiError & { readonly status: 404; readonly body: { title: string } })
        >
      >();
      expectTypeOf(api.post("/orders", undefined, { item: "tea", quantity: 0 })).toEqualTypeOf<
        Effect.Effect<
          Order,
          | HttpClientError.HttpClientError
          | (ApiError & { readonly status: 422; readonly body: { title: string } })
        >
      >();
      expectTypeOf(api.delete("/orders/{id}", { id: "1" })).toEqualTypeOf<
        Effect.Effect<undefined, HttpClientError.HttpClientError>
      >();
      return [
        api.get("/orders"),
        api.get(
          "/orders",
          { status: "open", tag: ["a", "b"] },
          { headers: { "x-request-id": "r" } },
        ),
        api.post("/orders", undefined, { item: "tea", quantity: 1 }),
        api.patch("/orders/{id}", { id: "1" }),
        api.patch("/orders/{id}", { id: "1" }, { quantity: 2 }),
        // @ts-expect-error The path parameter is required.
        api.get("/orders/{id}"),
        // @ts-expect-error The path parameter has the spec's type.
        api.get("/orders/{id}", { id: 1 }),
        // @ts-expect-error A required body.
        api.post("/orders", undefined),
        // @ts-expect-error The body must match the spec.
        api.post("/orders", undefined, { item: "tea" }),
        // @ts-expect-error A query value outside the enum.
        api.get("/orders", { status: "lost" }),
        // @ts-expect-error A path the spec does not declare.
        api.get("/nope"),
        // @ts-expect-error A method the path does not declare.
        api.post("/orders/{id}", { id: "1" }),
        // @ts-expect-error A query parameter the spec does not declare.
        api.get("/orders", { statu: "open" }),
      ];
    };
    expect(calls).toBeTypeOf("function");
  });

  it("builds the request from the spec: path encoding, repeated query values, headers and JSON body", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const server = yield* ordersServer();
          yield* clientOf(server.url, (api) =>
            Effect.gen(function* () {
              const order = yield* api.get("/orders/{id}", { id: "a b/c" });
              expect(order).toEqual({ id: "a b/c", item: "tea", quantity: 1 });
              yield* api.get(
                "/orders",
                { status: "open", limit: 5, tag: ["x", "y"] },
                { headers: { "x-request-id": "r-1" } },
              );
              const created = yield* api.post("/orders", undefined, { item: "tea", quantity: 3 });
              expect(created).toEqual({ id: "7", item: "tea", quantity: 3 });
              expect(yield* api.patch("/orders/{id}", { id: "1" }, { quantity: 9 })).toMatchObject({
                quantity: 9,
              });
              expect(yield* api.delete("/orders/{id}", { id: "1" })).toBeUndefined();
              const [, list, create] = server.seen;
              expect(server.seen[0]?.url).toBe("/orders/a%20b%2Fc");
              expect(list?.url).toBe("/orders?status=open&limit=5&tag=x&tag=y");
              expect(list?.headers["x-request-id"]).toBe("r-1");
              expect(create?.headers["content-type"]).toContain("application/json");
              expect(JSON.parse(create?.body ?? "")).toEqual({ item: "tea", quantity: 3 });
            }),
          );
        }),
      ),
    );
  });

  it("fails a declared error response with an ApiError carrying its status and typed body", async () => {
    const seen: HttpClientResponse.HttpClientResponse[] = [];
    @Middleware()
    class SeenResponses {
      @OnStage(ClientLifecycle, "result")
      result(context: FetchCallContext) {
        seen.push(context.result);
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const server = yield* ordersServer();
          yield* clientOf(
            server.url,
            (api) =>
              Effect.gen(function* () {
                const missing = yield* Effect.flip(api.get("/orders/{id}", { id: "missing" }));
                expect(missing).toBeInstanceOf(ApiError);
                if (missing instanceof ApiError) {
                  expectTypeOf(missing).toEqualTypeOf<
                    ApiError & { readonly status: 404; readonly body: { title: string } }
                  >();
                  expect(missing.status).toBe(404);
                  expect(missing.body).toEqual({ title: "no such order" });
                  expect(missing.response).toBe(seen[0]);
                  const error = new ApiError({
                    status: missing.status,
                    body: missing.body,
                    response: missing.response,
                  });
                  expect(yield* Effect.flip(error)).toBe(error);
                }
                const invalid = yield* Effect.flip(
                  api.post("/orders", undefined, { item: "tea", quantity: 0 }),
                );
                expect(invalid).toMatchObject({
                  _tag: "ApiError",
                  status: 422,
                  body: { title: "quantity must be positive" },
                });
                if (invalid instanceof ApiError) {
                  expect(invalid.response).toBe(seen[1]);
                }
              }),
            [SeenResponses],
          );
        }),
      ),
    );
  });

  it("runs the client lifecycle for typed calls, and rejects a missing path parameter at runtime", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const server = yield* ordersServer();
          yield* clientOf(
            server.url,
            (api) =>
              Effect.gen(function* () {
                yield* api.get("/orders");
                expect(server.seen[0]?.headers.authorization).toBe("Bearer t-1");
                const exit = yield* Effect.exit(
                  (api.get as unknown as (path: string) => Effect.Effect<unknown>)("/orders/{id}"),
                );
                expect(exit._tag).toBe("Failure");
              }),
            [{ middleware: StaticAuthMiddleware, parameters: { scheme: "bearer", token: "t-1" } }],
          );
        }),
      ),
    );
  });

  it("still works when Paths is omitted: any path, any params and body, unknown result", async () => {
    const Loose = createToken<FetchApi>("loose-api");
    // Type-checked, never called.
    const calls = (api: FetchApi) => {
      expectTypeOf(api.get("/anything")).toEqualTypeOf<
        Effect.Effect<unknown, HttpClientError.HttpClientError | ApiError>
      >();
      return [
        api.get("/orders/{id}", { id: "1", expand: true }, { headers: { "x-a": "b" } }),
        api.post("/orders", undefined, { whatever: 1 }),
        api.delete("/orders/{id}", { id: "1" }),
      ];
    };
    expect(calls).toBeTypeOf("function");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const server = yield* ordersServer();
          @Module()
          @UseClient({ token: Loose, client: fetchApi({ baseUrl: server.url }) })
          class App {
            onApplicationExecute(module: ModuleContext) {
              return Effect.gen(function* () {
                const api = module.get(Loose);
                expect(yield* api.get("/orders/{id}", { id: "a b", expand: "yes" })).toMatchObject({
                  id: "a b",
                });
                expect(
                  yield* api.post("/orders", undefined, { item: "tea", quantity: 2 }),
                ).toMatchObject({ id: "7" });
                expect(server.seen[0]?.url).toBe("/orders/a%20b?expand=yes");
                const failure = yield* Effect.flip(api.get("/orders/{id}", { id: "missing" }));
                expect(failure).toBeInstanceOf(ApiError);
              });
            }
          }
          yield* createApplication(App);
        }),
      ),
    );
  });
});
