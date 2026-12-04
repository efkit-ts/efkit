import type { ClientCallContext } from "@efkit/client";
import type { MiddlewareEntry } from "@efkit/events";
import { createModuleApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Effect, Exit, Fiber, Scope } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { fetchClient } from "../src/index.js";

const Api = createToken<HttpClient.HttpClient>("api");

/** A fetch that records the request and stays open until its signal aborts. */
function hanging() {
  const seen: { url: string; headers: Headers; signal: AbortSignal }[] = [];
  const impl = ((input: URL | string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal as AbortSignal;
      seen.push({ url: String(input), headers: new Headers(init?.headers), signal });
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })) as typeof fetch;
  return { impl, seen };
}

function app(options: Parameters<typeof fetchClient>[0]) {
  @Module()
  @UseClient({ token: Api, client: fetchClient(options) })
  class Root {}
  return createModuleApplication(Root);
}

describe("fetch client", () => {
  it("applies the base URL and default headers, which a request overrides", async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const impl = (async (input: URL | string, init?: RequestInit) => {
      seen.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response("ok");
    }) as typeof fetch;
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = (yield* app({
            baseUrl: "https://api.test/v1",
            headers: { "x-team": "a", accept: "text/plain" },
            fetch: impl,
          })).get(Api);
          const response = yield* client.get("/orders", {
            headers: { accept: "application/json" },
          });
          expect(yield* response.text).toBe("ok");
        }),
      ),
    );
    expect(seen[0]?.url).toBe("https://api.test/v1/orders");
    expect(seen[0]?.headers.get("x-team")).toBe("a");
    expect(seen[0]?.headers.get("accept")).toBe("application/json");
  });

  it("aborts the fetch when a request is interrupted", async () => {
    const { impl, seen } = hanging();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = (yield* app({ fetch: impl })).get(Api);
          const fiber = yield* Effect.forkChild(client.get("https://api.test/slow"));
          yield* Effect.yieldNow;
          yield* Effect.sleep("10 millis");
          expect(seen[0]?.signal.aborted).toBe(false);
          yield* Fiber.interrupt(fiber);
          expect(seen[0]?.signal.aborted).toBe(true);
        }),
      ),
    );
  });

  it("fails and aborts a request that exceeds the timeout", async () => {
    const { impl, seen } = hanging();
    const exit = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = (yield* app({ fetch: impl, timeout: "20 millis" })).get(Api);
          return yield* Effect.exit(client.get("https://api.test/slow"));
        }),
      ),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    expect(seen[0]?.signal.aborted).toBe(true);
  });

  it("aborts in-flight requests when the client closes, and interrupts later ones", async () => {
    const { impl, seen } = hanging();
    const scope = await Effect.runPromise(Scope.make());
    const client = await Effect.runPromise(
      Effect.map(app({ fetch: impl }), (application) => application.get(Api)).pipe(
        Scope.provide(scope),
      ),
    );
    const inflight = Effect.runPromiseExit(client.get("https://api.test/slow"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(seen[0]?.signal.aborted).toBe(false);
    await Effect.runPromise(Scope.close(scope, Exit.void));
    expect(Exit.isFailure(await inflight)).toBe(true);
    expect(seen[0]?.signal.aborted).toBe(true);
    const later = await Effect.runPromiseExit(client.get("https://api.test/late"));
    expect(Exit.isFailure(later)).toBe(true);
    expect(seen).toHaveLength(1);
  });

  describe("lifecycle middleware", () => {
    const echo = (log: string[]) =>
      (async (_input: URL | string, init?: RequestInit) => {
        log.push(`fetch:${new Headers(init?.headers).get("authorization") ?? "-"}`);
        return new Response("body", { status: 200 });
      }) as typeof fetch;

    function appWith(
      options: Parameters<typeof fetchClient>[0],
      middleware: readonly MiddlewareEntry[],
    ) {
      @Module()
      @UseClient({ token: Api, client: fetchClient(options), middleware })
      class Root {}
      return createModuleApplication(Root);
    }

    it("runs auth, envelope, the fetch and result in order, and middleware rewrites the request and result", async () => {
      const log: string[] = [];
      @Middleware()
      class Stages {
        @OnStage(ClientLifecycle, "auth")
        auth(context: ClientCallContext<HttpClientRequest.HttpClientRequest>) {
          log.push("auth");
          context.request = HttpClientRequest.bearerToken(context.request, "t");
        }

        @OnStage(ClientLifecycle, "envelope")
        envelope() {
          log.push("envelope");
        }

        @OnStage(ClientLifecycle, "result")
        result(context: ClientCallContext<HttpClientRequest.HttpClientRequest>) {
          log.push("result");
          context.result = HttpClientResponse.fromWeb(context.request, new Response("replaced"));
        }
      }
      const text = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const client = (yield* appWith({ fetch: echo(log) }, [Stages])).get(Api);
            return yield* Effect.flatMap(
              client.get("https://api.test/x"),
              (response) => response.text,
            );
          }),
        ),
      );
      expect(text).toBe("replaced");
      expect(log).toEqual(["auth", "envelope", "fetch:Bearer t", "result"]);
    });

    it("keeps each registration's middleware to its own client and preserves failures", async () => {
      const log: string[] = [];
      const failure = new Error("auth refused");
      @Middleware()
      class Refuse {
        @OnStage(ClientLifecycle, "auth")
        auth() {
          throw failure;
        }
      }
      @Middleware()
      class Mark {
        @OnStage(ClientLifecycle, "auth")
        auth() {
          log.push("mark");
        }
      }
      const Plain = createToken<HttpClient.HttpClient>("plain");
      @Module()
      @UseClient({ token: Api, client: fetchClient({ fetch: echo(log) }), middleware: [Refuse] })
      @UseClient({ token: Plain, client: fetchClient({ fetch: echo(log) }), middleware: [Mark] })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const application = yield* createModuleApplication(Root);
            const refused = yield* Effect.exit(application.get(Api).get("https://api.test/a"));
            expect(Exit.isFailure(refused)).toBe(true);
            expect(String(refused)).toContain("auth refused");
            yield* application.get(Plain).get("https://api.test/b");
          }),
        ),
      );
      expect(log).toEqual(["mark", "fetch:-"]);
    });

    it("rejects middleware for a client that cannot intercept", () => {
      expect(() =>
        UseClient({
          token: Api,
          client: { acquire: () => Effect.succeed({} as HttpClient.HttpClient) },
          middleware: [],
        })(class Root {} as never),
      ).toThrow(TypeError);
    });
  });
});
