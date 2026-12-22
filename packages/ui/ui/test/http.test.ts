import { createApi, type ApiFailure } from "@efkit/utils";
import { Context, Effect, Exit, Fiber, Layer, Schema, Scope } from "effect";
import {
  HttpClient,
  HttpClientError,
  HttpClientResponse,
  type HttpClient as EffectHttpClient,
} from "effect/http";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { AuthError, authHeaders } from "../src/auth.js";
import { createHttpClient, type ResponseParser } from "../src/http.js";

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
  readonly init: RequestInit | undefined;
}

function fakeFetch(
  status: number,
  body?: unknown,
  responseHeaders?: Record<string, string>,
  onRequest?: (url: string, init?: RequestInit) => void,
) {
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
    const url = String(input instanceof Request ? input.url : input);
    onRequest?.(url, init);
    seen.push({
      method: init?.method ?? request?.method ?? "GET",
      url,
      headers: new Headers(init?.headers ?? request?.headers),
      body: requestBody,
      init,
    });
    const headers = new Headers(responseHeaders);
    if (body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
  }) as typeof fetch;
  return { impl, seen };
}

function hanging() {
  const seen: { url: string; signal: AbortSignal }[] = [];
  const impl = ((input: URL | string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal as AbortSignal;
      seen.push({ url: String(input), signal });
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })) as typeof fetch;
  return { impl, seen };
}

describe("UI HTTP client typed requests", () => {
  it("is typed by ApiRequest: success, declared errors, parser errors and raw responses", () => {
    const client = createHttpClient().create();
    const parser: ResponseParser<Order, ParseFailed> = (response) =>
      response.json.pipe(
        Effect.map((value) => value as Order),
        Effect.mapError(() => new ParseFailed({ message: "parse failed" })),
      );
    const calls = (http: typeof client) => {
      const order = http.request(api.get("/orders/{id}", { id: "1" }));
      expectTypeOf(order).toExtend<
        Effect.Effect<
          Order,
          HttpClientError.HttpClientError | ApiFailure<Paths["/orders/{id}"]["get"]>
        >
      >();
      expectTypeOf(http.request(api.delete("/orders/{id}", { id: "1" }))).toExtend<
        Effect.Effect<undefined, HttpClientError.HttpClientError>
      >();
      expectTypeOf(http.request(api.get("/orders/{id}", { id: "1" }), { parser })).toExtend<
        Effect.Effect<
          Order,
          HttpClientError.HttpClientError | ApiFailure<Paths["/orders/{id}"]["get"]> | ParseFailed
        >
      >();
      const rawEffect: Effect.Effect<
        HttpClientResponse.HttpClientResponse,
        HttpClientError.HttpClientError
      > = http.request({ method: "GET", url: "/raw" });
      void rawEffect;
      return [
        http.request(api.get("/orders")),
        http.request(
          api.get(
            "/orders",
            { status: "open", tag: ["a", "b"] },
            { headers: { "x-request-id": "r" } },
          ),
        ),
        http.request(api.post("/orders", undefined, { item: "tea", quantity: 1 })),
        http.request(api.patch("/orders/{id}", { id: "1" })),
        http.request(api.patch("/orders/{id}", { id: "1" }, { quantity: 2 })),
        // @ts-expect-error The path parameter is required.
        http.request(api.get("/orders/{id}")),
        // @ts-expect-error The body must match the spec.
        http.request(api.post("/orders", undefined, { item: "tea" })),
      ];
    };
    expect(calls).toBeTypeOf("function");
  });

  it("executes descriptors, prepends baseUrl and parses JSON by default", async () => {
    const { impl, seen } = fakeFetch(200, {
      id: "a b/c",
      item: "tea",
      quantity: 1,
    });
    const http = createHttpClient({ baseUrl: "https://api.test/v1", fetch: impl }).create();
    const order = await http.request(api.get("/orders/{id}", { id: "a b/c" })).promise();
    expect(order).toEqual({ id: "a b/c", item: "tea", quantity: 1 });
    expect(seen[0]?.method).toBe("GET");
    expect(seen[0]?.url).toBe("https://api.test/v1/orders/a%20b%2Fc");
    await http.close();
  });

  it("sends path, query, headers and JSON bodies through the descriptor", async () => {
    const { impl, seen } = fakeFetch(201, {
      id: "7",
      item: "tea",
      quantity: 3,
    });
    const http = createHttpClient({ baseUrl: "https://api.test/v1", fetch: impl }).create();
    await http
      .request(
        api.get(
          "/orders",
          { status: "open", limit: 5, tag: ["x", "y"] },
          { headers: { "x-request-id": "r-1" } },
        ),
      )
      .promise();
    const created = await http
      .request(api.post("/orders", undefined, { item: "tea", quantity: 3 }))
      .promise();
    expect(created).toEqual({ id: "7", item: "tea", quantity: 3 });
    expect(seen[0]?.url).toBe("https://api.test/v1/orders?status=open&limit=5&tag=x&tag=y");
    expect(seen[0]?.headers.get("x-request-id")).toBe("r-1");
    expect(seen[1]?.method).toBe("POST");
    expect(seen[1]?.headers.get("content-type")).toContain("application/json");
    expect(JSON.parse(seen[1]?.body ?? "")).toEqual({ item: "tea", quantity: 3 });
    await http.close();
  });

  it("returns undefined for 204, 205, content-length 0 and empty bodies without calling the parser", async () => {
    for (const [status, headers] of [
      [204, {}],
      [205, {}],
      [200, { "content-length": "0" }],
    ] as const) {
      const { impl } = fakeFetch(status, undefined, headers);
      let parsed = false;
      const http = createHttpClient({ baseUrl: "https://api.test", fetch: impl }).create();
      const result = await http
        .request(api.delete("/orders/{id}", { id: "1" }), {
          parser: (response) =>
            Effect.sync(() => {
              parsed = true;
              return response.status as never;
            }),
        })
        .promise();
      expect(result).toBeUndefined();
      expect(parsed).toBe(false);
      await http.close();
    }

    const { impl } = fakeFetch(200);
    const http = createHttpClient({ baseUrl: "https://api.test", fetch: impl }).create();
    expect(await http.request(api.get("/orders")).promise()).toBeUndefined();
    await http.close();
  });

  it("maps non-2xx responses to ApiError with status, parsed body and the live response", async () => {
    const { impl } = fakeFetch(404, { title: "no such order" });
    const http = createHttpClient({ baseUrl: "https://api.test", fetch: impl }).create();
    const failure = await Effect.flip(
      http.request(api.get("/orders/{id}", { id: "missing" })),
    ).pipe(Effect.runPromise);
    expect(failure).toMatchObject({
      _tag: "ApiError",
      status: 404,
      body: { title: "no such order" },
    });
    expect((failure as { response: unknown }).response).toBeDefined();
    await http.close();
  });

  it("uses a supplied parser, config parser and schema and propagates parser failures", async () => {
    const { impl } = fakeFetch(200, { id: "1", item: "tea", quantity: "bad" });
    const http = createHttpClient({ baseUrl: "https://api.test", fetch: impl }).create();
    const parser: ResponseParser<Order, ParseFailed> = () =>
      Effect.fail(new ParseFailed({ message: "parse failed" }));
    const exit = await Effect.exit(
      http.request(api.get("/orders/{id}", { id: "1" }), { parser }),
    ).pipe(Effect.runPromise);
    expect(exit._tag).toBe("Failure");

    const schema = Schema.Struct({
      id: Schema.String,
      item: Schema.String,
      quantity: Schema.Number,
    });
    const schemaExit = await Effect.exit(
      http.request(api.get("/orders/{id}", { id: "1" }), { schema }),
    ).pipe(Effect.runPromise);
    expect(schemaExit._tag).toBe("Failure");

    const goodFetch = fakeFetch(200, { id: "1", item: "tea", quantity: 2 });
    const good = createHttpClient({ baseUrl: "https://api.test", fetch: goodFetch.impl }).create();
    expect(await good.request(api.get("/orders/{id}", { id: "1" }), { schema }).promise()).toEqual({
      id: "1",
      item: "tea",
      quantity: 2,
    });
    await good.close();

    const configParser = vi.fn((response: HttpClientResponse.HttpClientResponse) =>
      Effect.succeed({ parsed: response.status }),
    );
    const configured = createHttpClient({
      baseUrl: "https://api.test",
      fetch: impl,
      parser: configParser,
    }).create();
    expect(await configured.request(api.get("/orders")).promise()).toEqual({ parsed: 200 });
    expect(configParser).toHaveBeenCalledTimes(1);
    await http.close();
    await configured.close();
  });

  it("keeps middleware on the call and returns raw responses unparsed without status mapping", async () => {
    const { impl, seen } = fakeFetch(500, "not json");
    const http = createHttpClient({ baseUrl: "https://api.test/v1", fetch: impl }).create();
    const response = await http
      .request({
        method: "POST",
        url: "/raw",
        headers: { "x-a": "1" },
        query: { tag: ["x", "y"] },
        body: { value: 1 },
      })
      .promise();
    expect(response.status).toBe(500);
    expect(await Effect.runPromise(response.text)).toBe(JSON.stringify("not json"));
    expect(seen[0]?.method).toBe("POST");
    expect(seen[0]?.url).toBe("https://api.test/v1/raw?tag=x&tag=y");
    expect(seen[0]?.headers.get("x-a")).toBe("1");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ value: 1 });
    await http.close();
  });

  it("supports raw get with request options", async () => {
    const { impl, seen } = fakeFetch(404, { title: "missing" });
    const http = createHttpClient({ baseUrl: "https://api.test", fetch: impl }).create();
    const response = await http
      .get("/orders", {
        headers: { accept: "application/json" },
        urlParams: { page: 2 },
      })
      .promise();
    expect(response.status).toBe(404);
    expect(seen[0]?.url).toBe("https://api.test/orders?page=2");
    expect(seen[0]?.headers.get("accept")).toBe("application/json");
    await http.close();
  });
});

describe("UI HTTP client headers and transport", () => {
  it("applies base URL and default headers, which a request overrides", async () => {
    const { impl, seen } = fakeFetch(200, undefined);
    const http = createHttpClient({
      baseUrl: "https://api.test/v1",
      headers: { "x-team": "a", accept: "text/plain" },
      fetch: impl,
    }).create();
    await http.get("/orders", { headers: { accept: "application/json" } }).promise();
    expect(seen[0]?.url).toBe("https://api.test/v1/orders");
    expect(seen[0]?.headers.get("x-team")).toBe("a");
    expect(seen[0]?.headers.get("accept")).toBe("application/json");
    await http.close();
  });

  it("leaves absolute URLs unchanged when a base URL is configured", async () => {
    const { impl, seen } = fakeFetch(200, undefined);
    const http = createHttpClient({ baseUrl: "https://api.test/v1", fetch: impl }).create();
    await http.get("https://other.test/orders").promise();
    await http.request({ method: "GET", url: "https://other.test/raw" }).promise();
    expect(seen.map((entry) => entry.url)).toEqual([
      "https://other.test/orders",
      "https://other.test/raw",
    ]);
    await http.close();
  });

  it("runs a generic header provider per request and lets provider headers win", async () => {
    const { impl, seen } = fakeFetch(200, { ok: true });
    let calls = 0;
    const provider = () =>
      Effect.sync(() => {
        calls += 1;
        return { authorization: `Bearer t-${calls}`, "x-extra": "yes" };
      });
    const http = createHttpClient({
      baseUrl: "https://api.test",
      headers: provider,
      fetch: impl,
    }).create();
    await http
      .request(
        api.get("/orders/{id}", { id: "1" }, { headers: { authorization: "stale", "x-req": "1" } }),
      )
      .promise();
    await http.get("/orders").promise();
    expect(calls).toBe(2);
    expect(seen[0]?.headers.get("authorization")).toBe("Bearer t-1");
    expect(seen[0]?.headers.get("x-extra")).toBe("yes");
    expect(seen[0]?.headers.get("x-req")).toBe("1");
    expect(seen[1]?.headers.get("authorization")).toBe("Bearer t-2");
    await http.close();
  });

  it("propagates provider failures before the network call", async () => {
    const { impl, seen } = fakeFetch(200, { ok: true });
    const failure = new ParseFailed({ message: "no token" });
    const http = createHttpClient({
      baseUrl: "https://api.test",
      headers: () => Effect.fail(failure),
      fetch: impl,
    }).create();
    const caught = await Effect.flip(http.get("/orders")).pipe(Effect.runPromise);
    expect(caught).toBe(failure);
    expect(seen).toHaveLength(0);
    await http.close();
  });

  it("uses authHeaders as a generic provider", async () => {
    const { impl, seen } = fakeFetch(200, { ok: true });
    const provider = authHeaders({
      accessToken: () =>
        Object.assign(Effect.succeed("token-1"), {
          promise: () => Promise.resolve("token-1"),
        }),
    });
    const http = createHttpClient({
      baseUrl: "https://api.test",
      headers: provider,
      fetch: impl,
    }).create();
    await http.get("/orders").promise();
    expect(seen[0]?.headers.get("authorization")).toBe("Bearer token-1");
    await http.close();
  });

  it("authHeaders sends nothing for a missing token and propagates auth errors", async () => {
    const missing = authHeaders({
      accessToken: () =>
        Object.assign(Effect.succeed(null), { promise: () => Promise.resolve(null) }),
    });
    expect(await Effect.runPromise(missing())).toEqual({});
    const failure = new AuthError({ code: "renew", message: "no token" });
    const failing = authHeaders({
      accessToken: () =>
        Object.assign(Effect.fail(failure), { promise: () => Promise.reject(failure) }),
    });
    const caught = await Effect.flip(failing()).pipe(Effect.runPromise);
    expect(caught).toBe(failure);
  });

  it("applies fetch overrides and requestInit defaults", async () => {
    const { impl, seen } = fakeFetch(200, { ok: true });
    const http = createHttpClient({
      baseUrl: "https://api.test",
      fetch: impl,
      requestInit: { credentials: "include", cache: "no-store", redirect: "manual" },
    }).create();
    await http.get("/orders").promise();
    expect(seen[0]?.init?.credentials).toBe("include");
    expect(seen[0]?.init?.cache).toBe("no-store");
    expect(seen[0]?.init?.redirect).toBe("manual");
    await http.close();
  });

  it("uses a supplied HttpClient instead of the default transport", async () => {
    const requests: string[] = [];
    const fakeClient = HttpClient.make((request) =>
      Effect.sync(() => {
        requests.push(`${request.method} ${request.url}`);
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );
    const http = createHttpClient({
      baseUrl: "https://api.test",
      httpClient: fakeClient as EffectHttpClient.HttpClient,
    }).create();
    expect(await http.request(api.get("/orders")).promise()).toEqual({ ok: true });
    expect(requests).toEqual(["GET https://api.test/orders"]);
    await http.close();
  });

  it("fails and aborts a request that exceeds the timeout", async () => {
    const { impl, seen } = hanging();
    const http = createHttpClient({ fetch: impl, timeout: "20 millis" }).create();
    const exit = await Effect.exit(http.get("https://api.test/slow")).pipe(Effect.runPromise);
    expect(Exit.isFailure(exit)).toBe(true);
    expect(seen[0]?.signal.aborted).toBe(true);
    await http.close();
  });

  it("aborts the fetch when a request is interrupted", async () => {
    const { impl, seen } = hanging();
    const http = createHttpClient({ fetch: impl }).create();
    const aborted = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(http.get("https://api.test/slow"));
        yield* Effect.yieldNow;
        yield* Effect.sleep("10 millis");
        const before = seen[0]?.signal.aborted;
        yield* Fiber.interrupt(fiber);
        return { before, after: seen[0]?.signal.aborted };
      }),
    );
    expect(aborted).toEqual({ before: false, after: true });
    await http.close();
  });

  it("drains in-flight work on close and rejects later requests", async () => {
    let entered!: () => void;
    let release!: () => void;
    const enteredPromise = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const impl = (async (input: URL | string) => {
      entered();
      await gate;
      return new Response(JSON.stringify({ url: String(input) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const http = createHttpClient({ fetch: impl }).create();
    const pending = http.get("https://api.test/slow").promise();
    const createdBeforeClose = http.get("https://api.test/early-late");
    await enteredPromise;
    let closed = false;
    const closing = http.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(closed).toBe(false);
    release();
    const response = await pending;
    expect(response.status).toBe(200);
    await closing;
    expect(closed).toBe(true);
    await expect(http.get("https://api.test/late").promise()).rejects.toThrow(
      "EventBus is shut down",
    );
    await expect(createdBeforeClose.promise()).rejects.toThrow("EventBus is shut down");
    await http.close();
  });

  it("keeps multiple clients isolated and closes them independently", async () => {
    const first = fakeFetch(200, { client: 1 });
    const second = fakeFetch(200, { client: 2 });
    const one = createHttpClient({
      baseUrl: "https://one.test",
      headers: { "x-client": "one" },
      fetch: first.impl,
    }).create();
    const two = createHttpClient({
      baseUrl: "https://two.test",
      headers: { "x-client": "two" },
      fetch: second.impl,
    }).create();
    expect(await one.request(api.get("/orders")).promise()).toEqual({ client: 1 });
    expect(await two.request(api.get("/orders")).promise()).toEqual({ client: 2 });
    expect(first.seen[0]?.headers.get("x-client")).toBe("one");
    expect(second.seen[0]?.headers.get("x-client")).toBe("two");
    await one.close();
    expect(await two.request(api.get("/orders")).promise()).toEqual({ client: 2 });
    await two.close();
  });

  it("resolves global fetch when a request runs", async () => {
    const original = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (input: URL | string) => {
      seen.push(String(input));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const http = createHttpClient({ baseUrl: "https://api.test" }).create();
      expect(await http.request(api.get("/orders")).promise()).toEqual({ ok: true });
      expect(seen).toEqual(["https://api.test/orders"]);
      await http.close();
    } finally {
      globalThis.fetch = original;
    }
  });

  it("does not touch global fetch when created", async () => {
    const original = globalThis.fetch;
    Object.defineProperty(globalThis, "fetch", { value: undefined, configurable: true });
    try {
      const http = createHttpClient().create();
      await http.close();
    } finally {
      Object.defineProperty(globalThis, "fetch", { value: original, configurable: true });
    }
  });
});

describe("HttpService layer", () => {
  it("creates a distinct token per client, resolves through yield*, and closes with the layer", async () => {
    const first = fakeFetch(200, { client: 1 });
    const HttpService = createHttpClient({ baseUrl: "https://one.test", fetch: first.impl });
    const other = createHttpClient({ baseUrl: "https://two.test", fetch: first.impl });
    expect(HttpService).not.toBe(other);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const http = yield* HttpService;
        return yield* http.request(api.get("/orders"));
      }).pipe(Effect.provide(HttpService.layer)),
    );
    expect(result).toEqual({ client: 1 });
    expect(first.seen[0]?.url).toBe("https://one.test/orders");

    const scope = Effect.runSync(Scope.make());
    const context = Effect.runSync(Scope.provide(Layer.build(HttpService.layer), scope));
    const http = Context.get(context, HttpService);
    expect(await http.request(api.get("/orders")).promise()).toEqual({ client: 1 });
    await Effect.runPromise(Scope.close(scope, Exit.void));
    await expect(http.get("https://one.test/late").promise()).rejects.toThrow(
      "EventBus is shut down",
    );
  });
});
