import type { ModuleContext } from "@efkit/core";
import type { MiddlewareEntry } from "@efkit/events";
import type { ApiFailure } from "@efkit/utils";
import type { HttpClientError } from "effect/http";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { createApi } from "@efkit/utils";
import { Effect, Schema } from "effect";
import { HttpClientRequest, HttpClientResponse } from "effect/http";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { FetchCallContext, FetchClient, FetchClientOptions } from "../src/index.js";
import { ApiError, fetchClient } from "../src/index.js";

type Order = { id: string; item: string; quantity: number };
type NewOrder = { item: string; quantity: number };
type OrderPatch = { quantity?: number };
type Problem = { title: string };

interface Paths {
  "/orders": {
    get: {
      request: {
        query?: {
          status?: "open" | "shipped";
          limit?: number;
          tag?: string[];
        };
        headers?: {
          "x-request-id"?: string;
        };
      };
      responses: {
        "200": Order[];
      };
    };
    post: {
      request: {
        body: NewOrder;
      };
      responses: {
        "201": Order;
        "422": Problem;
      };
    };
  };
  "/orders/{id}": {
    get: {
      request: {
        path: {
          id: string;
        };
      };
      responses: {
        "200": Order;
        "404": Problem;
      };
    };
    patch: {
      request: {
        path: {
          id: string;
        };
        body?: OrderPatch;
      };
      responses: {
        "200": Order;
      };
    };
    delete: {
      request: {
        path: {
          id: string;
        };
      };
      responses: {
        "204": undefined;
      };
    };
  };
}

const api = createApi<Paths>();

class ParseFailed extends Schema.TaggedError<ParseFailed>()("ParseFailed", {
  message: Schema.String,
}) {}

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  readonly body: string | undefined;
}

function fakeFetch(status: number, body?: unknown, responseHeaders?: Record<string, string>) {
  const seen: Seen[] = [];
  const impl = (async (input: URL | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const requestBody =
      init?.body === undefined
        ? undefined
        : typeof init.body === "string"
          ? init.body
          : init.body instanceof Uint8Array
            ? new TextDecoder().decode(init.body)
            : init.body instanceof ArrayBuffer
              ? new TextDecoder().decode(new Uint8Array(init.body))
              : undefined;
    seen.push({
      method: init?.method ?? request?.method ?? "GET",
      url: String(input instanceof Request ? input.url : input),
      headers: new Headers(init?.headers ?? request?.headers),
      body: requestBody,
    });
    const headers = new Headers(responseHeaders);
    if (body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
  }) as typeof fetch;
  return { impl, seen };
}

const Api = createToken<FetchClient>("api");

function clientOf(
  options: FetchClientOptions,
  execute: (client: FetchClient) => Effect.Effect<unknown, unknown>,
  middleware?: readonly MiddlewareEntry[],
) {
  @Module()
  @UseClient({
    token: Api,
    client: fetchClient(options),
    ...(middleware ? { middleware } : {}),
  })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module.get(Api));
    }
  }
  return createApplication(Root);
}

describe("fetch client typed requests", () => {
  it("is typed by ApiRequest: success, declared errors, parser errors and raw responses", () => {
    const parser = (response: HttpClientResponse.HttpClientResponse) =>
      response.json.pipe(
        Effect.map((value) => value as Order),
        Effect.mapError(() => new ParseFailed({ message: "parse failed" })),
      );
    const calls = (client: FetchClient) => {
      const order = client.request(api.get("/orders/{id}", { id: "1" }));
      expectTypeOf(order).toEqualTypeOf<
        Effect.Effect<
          Order,
          HttpClientError.HttpClientError | ApiFailure<Paths["/orders/{id}"]["get"]>
        >
      >();
      expectTypeOf(client.request(api.delete("/orders/{id}", { id: "1" }))).toEqualTypeOf<
        Effect.Effect<undefined, HttpClientError.HttpClientError>
      >();
      expectTypeOf(client.request(api.get("/orders/{id}", { id: "1" }), { parser })).toEqualTypeOf<
        Effect.Effect<
          Order,
          HttpClientError.HttpClientError | ApiFailure<Paths["/orders/{id}"]["get"]> | ParseFailed
        >
      >();
      expectTypeOf(client.request({ method: "GET", url: "/raw" })).toEqualTypeOf<
        Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError>
      >();
      return [
        client.request(api.get("/orders")),
        client.request(
          api.get(
            "/orders",
            { status: "open", tag: ["a", "b"] },
            { headers: { "x-request-id": "r" } },
          ),
        ),
        client.request(api.post("/orders", undefined, { item: "tea", quantity: 1 })),
        client.request(api.patch("/orders/{id}", { id: "1" })),
        client.request(api.patch("/orders/{id}", { id: "1" }, { quantity: 2 })),
        // @ts-expect-error The path parameter is required.
        client.request(api.get("/orders/{id}")),
        // @ts-expect-error The body must match the spec.
        client.request(api.post("/orders", undefined, { item: "tea" })),
      ];
    };
    expect(calls).toBeTypeOf("function");
  });

  it("executes descriptors, parses JSON by default and keeps middleware on the call", async () => {
    const { impl, seen } = fakeFetch(200, {
      id: "a b/c",
      item: "tea",
      quantity: 1,
    });
    await Effect.runPromise(
      clientOf({ baseUrl: "https://api.test/v1", fetch: impl }, (client) =>
        Effect.gen(function* () {
          const order = yield* client.request(api.get("/orders/{id}", { id: "a b/c" }));
          expect(order).toEqual({ id: "a b/c", item: "tea", quantity: 1 });
        }),
      ),
    );
    expect(seen[0]?.method).toBe("GET");
    expect(seen[0]?.url).toBe("https://api.test/v1/orders/a%20b%2Fc");
  });

  it("sends path, query, headers and JSON bodies through the descriptor", async () => {
    const { impl, seen } = fakeFetch(201, {
      id: "7",
      item: "tea",
      quantity: 3,
    });
    await Effect.runPromise(
      clientOf({ baseUrl: "https://api.test/v1", fetch: impl }, (client) =>
        Effect.gen(function* () {
          yield* client.request(
            api.get(
              "/orders",
              { status: "open", limit: 5, tag: ["x", "y"] },
              { headers: { "x-request-id": "r-1" } },
            ),
          );
          const created = yield* client.request(
            api.post("/orders", undefined, { item: "tea", quantity: 3 }),
          );
          expect(created).toEqual({ id: "7", item: "tea", quantity: 3 });
        }),
      ),
    );
    expect(seen[0]?.url).toBe("https://api.test/v1/orders?status=open&limit=5&tag=x&tag=y");
    expect(seen[0]?.headers.get("x-request-id")).toBe("r-1");
    expect(seen[1]?.method).toBe("POST");
    expect(seen[1]?.headers.get("content-type")).toContain("application/json");
    expect(JSON.parse(seen[1]?.body ?? "")).toEqual({ item: "tea", quantity: 3 });
  });

  it("returns undefined for 204, 205 and content-length: 0 without calling the parser", async () => {
    for (const [status, headers] of [
      [204, {}],
      [205, {}],
      [200, { "content-length": "0" }],
    ] as const) {
      const { impl } = fakeFetch(status, undefined, headers);
      let parsed = false;
      await Effect.runPromise(
        clientOf({ baseUrl: "https://api.test", fetch: impl }, (client) =>
          Effect.gen(function* () {
            const result = yield* client.request(api.delete("/orders/{id}", { id: "1" }), {
              parser: (response) =>
                Effect.sync(() => {
                  parsed = true;
                  return response.status as never;
                }),
            });
            expect(result).toBeUndefined();
          }),
        ),
      );
      expect(parsed).toBe(false);
    }
  });

  it("maps non-2xx responses to ApiError with status, parsed body and the live response", async () => {
    const { impl } = fakeFetch(404, { title: "no such order" });
    let seenResponse: HttpClientResponse.HttpClientResponse | undefined;
    await Effect.runPromise(
      clientOf({ baseUrl: "https://api.test", fetch: impl }, (client) =>
        Effect.gen(function* () {
          const failure = yield* Effect.flip(
            client.request(api.get("/orders/{id}", { id: "missing" })),
          );
          expect(failure).toBeInstanceOf(ApiError);
          if (failure instanceof ApiError) {
            expect(failure.status).toBe(404);
            expect(failure.body).toEqual({ title: "no such order" });
            seenResponse = failure.response;
          }
        }),
      ),
    );
    expect(seenResponse).toBeDefined();
  });

  it("uses a supplied parser and propagates parser failures in the typed error union", async () => {
    const { impl } = fakeFetch(200, { id: "1", item: "tea", quantity: "bad" });
    await Effect.runPromise(
      clientOf({ baseUrl: "https://api.test", fetch: impl }, (client) =>
        Effect.gen(function* () {
          const parser = HttpClientResponse.schemaBodyJson(
            Schema.Struct({
              id: Schema.String,
              item: Schema.String,
              quantity: Schema.Number,
            }),
          );
          const exit = yield* Effect.exit(
            client.request(api.get("/orders/{id}", { id: "1" }), { parser }),
          );
          expect(exit._tag).toBe("Failure");
        }),
      ),
    );
  });

  it("runs UseClient middleware for both typed and raw requests", async () => {
    const { impl, seen } = fakeFetch(200, { id: "1", item: "tea", quantity: 1 });
    const log: string[] = [];
    @Middleware()
    class Auth {
      @OnStage(ClientLifecycle, "auth")
      auth(context: FetchCallContext) {
        log.push("auth");
        context.request = HttpClientRequest.bearerToken(context.request, "t-1");
      }
      @OnStage(ClientLifecycle, "result")
      result() {
        log.push("result");
      }
    }
    await Effect.runPromise(
      clientOf(
        { baseUrl: "https://api.test", fetch: impl },
        (client) =>
          Effect.gen(function* () {
            yield* client.request(api.get("/orders/{id}", { id: "1" }));
            const raw = yield* client.request({ method: "GET", url: "/raw" });
            expect(raw.status).toBe(200);
          }),
        [Auth],
      ),
    );
    expect(log).toEqual(["auth", "result", "auth", "result"]);
    expect(seen[0]?.headers.get("authorization")).toBe("Bearer t-1");
    expect(seen[1]?.headers.get("authorization")).toBe("Bearer t-1");
  });

  it("executes a raw request with method, query, headers and body, returning the response unparsed", async () => {
    const { impl, seen } = fakeFetch(500, "not json");
    await Effect.runPromise(
      clientOf({ baseUrl: "https://api.test/v1", fetch: impl }, (client) =>
        Effect.gen(function* () {
          const response = yield* client.request({
            method: "POST",
            url: "/raw",
            headers: { "x-a": "1" },
            query: { tag: ["x", "y"] },
            body: { value: 1 },
          });
          expect(response.status).toBe(500);
          expect(yield* response.text).toBe(JSON.stringify("not json"));
        }),
      ),
    );
    expect(seen[0]?.method).toBe("POST");
    expect(seen[0]?.url).toBe("https://api.test/v1/raw?tag=x&tag=y");
    expect(seen[0]?.headers.get("x-a")).toBe("1");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ value: 1 });
  });
});
