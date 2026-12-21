import type { ClientCallContext } from "@efkit/client";
import type { ModuleContext } from "@efkit/core";
import type { MiddlewareEntry } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Effect, Exit, Fiber } from "effect";
import { HttpClientRequest, HttpClientResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import type { FetchClient } from "../src/index.js";
import { fetchClient } from "../src/index.js";

const Api = createToken<FetchClient>("api");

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

function app(
  options: Parameters<typeof fetchClient>[0],
  execute: (client: FetchClient) => Effect.Effect<unknown, unknown>,
) {
  @Module()
  @UseClient({ token: Api, client: fetchClient(options) })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module.get(Api));
    }
  }
  return createApplication(Root);
}

describe("fetch client", () => {
  it("applies the base URL and default headers, which a request overrides", async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const impl = (async (input: URL | string, init?: RequestInit) => {
      seen.push({ url: String(input), headers: new Headers(init?.headers) });
      return new Response("ok");
    }) as typeof fetch;
    await Effect.runPromise(
      app(
        {
          baseUrl: "https://api.test/v1",
          headers: { "x-team": "a", accept: "text/plain" },
          fetch: impl,
        },
        (client) =>
          Effect.gen(function* () {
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

  it("leaves absolute URLs unchanged when a base URL is configured", async () => {
    const seen: string[] = [];
    const impl = (async (input: URL | string) => {
      seen.push(String(input));
      return new Response("ok");
    }) as typeof fetch;
    await Effect.runPromise(
      app({ baseUrl: "https://api.test/v1", fetch: impl }, (client) =>
        Effect.gen(function* () {
          yield* client.get("https://other.test/orders");
          yield* client.request({ method: "GET", url: "https://other.test/raw" });
        }),
      ),
    );
    expect(seen).toEqual(["https://other.test/orders", "https://other.test/raw"]);
  });

  it("applies timeout and abort to raw request calls", async () => {
    const { impl, seen } = hanging();
    await Effect.runPromise(
      app({ fetch: impl, timeout: "20 millis" }, (client) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            client.request({ method: "GET", url: "https://api.test/slow" }),
          );
          expect(Exit.isFailure(exit)).toBe(true);
        }),
      ),
    );
    expect(seen[0]?.signal.aborted).toBe(true);
  });

  it("aborts the fetch when a request is interrupted", async () => {
    const { impl, seen } = hanging();
    await Effect.runPromise(
      app({ fetch: impl }, (client) =>
        Effect.gen(function* () {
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
    await Effect.runPromise(
      app({ fetch: impl, timeout: "20 millis" }, (client) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(client.get("https://api.test/slow"));
          expect(Exit.isFailure(exit)).toBe(true);
        }),
      ),
    );
    expect(seen[0]?.signal.aborted).toBe(true);
  });

  it("aborts in-flight requests when the client closes, and interrupts later ones", async () => {
    const { impl, seen } = hanging();
    let inflight!: Promise<Exit.Exit<HttpClientResponse.HttpClientResponse, unknown>>;
    let late!: () => Effect.Effect<HttpClientResponse.HttpClientResponse, unknown>;
    await Effect.runPromise(
      app({ fetch: impl }, (client) =>
        Effect.promise(async () => {
          inflight = Effect.runPromiseExit(client.get("https://api.test/slow"));
          late = () => client.get("https://api.test/late");
          await new Promise((resolve) => setTimeout(resolve, 10));
          expect(seen[0]?.signal.aborted).toBe(false);
        }),
      ),
    );
    expect(Exit.isFailure(await inflight)).toBe(true);
    expect(seen[0]?.signal.aborted).toBe(true);
    const later = await Effect.runPromiseExit(late());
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
      execute: (client: FetchClient) => Effect.Effect<unknown, unknown>,
    ) {
      @Module()
      @UseClient({ token: Api, client: fetchClient(options), middleware })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return execute(module.get(Api));
        }
      }
      return createApplication(Root);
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
      await Effect.runPromise(
        appWith({ fetch: echo(log) }, [Stages], (client) =>
          Effect.gen(function* () {
            const text = yield* Effect.flatMap(
              client.get("https://api.test/x"),
              (response) => response.text,
            );
            expect(text).toBe("replaced");
          }),
        ),
      );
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
      const Plain = createToken<FetchClient>("plain");
      @Module()
      @UseClient({ token: Api, client: fetchClient({ fetch: echo(log) }), middleware: [Refuse] })
      @UseClient({ token: Plain, client: fetchClient({ fetch: echo(log) }), middleware: [Mark] })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            const refused = yield* Effect.exit(module.get(Api).get("https://api.test/a"));
            expect(Exit.isFailure(refused)).toBe(true);
            expect(String(refused)).toContain("auth refused");
            yield* module.get(Plain).get("https://api.test/b");
          });
        }
      }
      await Effect.runPromise(createApplication(Root));
      expect(log).toEqual(["mark", "fetch:-"]);
    });

    it("rejects middleware for a client that cannot intercept", () => {
      expect(() =>
        UseClient({
          token: Api,
          client: { acquire: {} as FetchClient },
          middleware: [],
        })(class Root {} as never),
      ).toThrow(TypeError);
    });
  });
});
