import { NodeHttpServer } from "@effect/platform-node";
import { Module } from "@efkit/core";
import { Query, Subscription, UseGraphql } from "@efkit/graphql";
import { layer as uws } from "@efkit/http-uws";
import { Context, Deferred, Effect, Layer, Schema, Stream } from "effect";
import { HttpServer } from "effect/http";
import { createServer } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { yoga } from "../src/index.js";
import { readSse } from "./read-sse.js";
import { runApplication } from "./run-application.js";
import { subscriptionRequest } from "./subscription-request.js";

@Query(Schema.String, { name: "ready" })
class Ready {
  handle() {
    return "ready";
  }
}

describe.each([
  ["Node", () => NodeHttpServer.layer(createServer, { port: 0 })],
  ["uWS", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices)],
] as const)("%s GraphQL subscriptions", (_host, serverLayer) => {
  it.each(["EOF", "disconnect", "shutdown"] as const)(
    "releases an acquired source exactly once on %s",
    async (end) => {
      const pulling = Deferred.makeUnsafe<void>();
      const second = Deferred.makeUnsafe<void>();
      const interrupted = vi.fn();
      const released = Deferred.makeUnsafe<void>();
      const release = vi.fn(() => Deferred.succeed(released, undefined));
      const Tick = Schema.Struct({ count: Schema.FiniteFromString }).annotate({
        identifier: "Tick",
      });
      @Subscription(Tick, { name: "ticks" })
      class Ticks {
        handle() {
          return Stream.fromEffect(
            Effect.acquireRelease(Effect.succeed({ count: 41 }), release),
          ).pipe(
            Stream.concat(
              Stream.fromEffect(
                Deferred.succeed(pulling, undefined).pipe(
                  Effect.andThen(Deferred.await(second)),
                  Effect.onInterrupt(() => Effect.sync(interrupted)),
                  Effect.as({ count: 42 }),
                ),
              ),
            ),
            Stream.scoped,
          );
        }
      }
      @Module()
      @UseGraphql({ adapter: yoga({ path: "/api/graphql" }), handlers: [Ready, Ticks] })
      class Root {}

      const client = new AbortController();
      try {
        await Effect.runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const services = yield* Layer.build(serverLayer());
              const server = Context.get(services, HttpServer.HttpServer);
              const url = `${HttpServer.formatAddress(server.address)}/api/graphql`;
              yield* runApplication(
                Root,
                Effect.gen(function* () {
                  const response = yield* Effect.promise(() =>
                    fetch(
                      url,
                      subscriptionRequest(
                        "subscription { updates: ticks { count } }",
                        AbortSignal.any([client.signal, AbortSignal.timeout(4_000)]),
                      ),
                    ),
                  );
                  expect(response.headers.get("content-type")).toContain("text/event-stream");
                  const sse = readSse(response);
                  expect(yield* Effect.promise(sse.next)).toEqual({
                    event: "next",
                    data: { data: { updates: { count: "41" } } },
                  });
                  yield* Deferred.await(pulling).pipe(Effect.timeout("2 seconds"));
                  expect(release).not.toHaveBeenCalled();

                  if (end === "disconnect") {
                    client.abort();
                    yield* Deferred.await(released).pipe(Effect.timeout("2 seconds"));
                  } else if (end === "EOF") {
                    yield* Deferred.succeed(second, undefined);
                    expect(yield* Effect.promise(sse.next)).toEqual({
                      event: "next",
                      data: { data: { updates: { count: "42" } } },
                    });
                    expect(yield* Effect.promise(sse.next)).toEqual({
                      event: "complete",
                      data: undefined,
                    });
                    expect(yield* Effect.promise(sse.next)).toBeUndefined();
                  }
                  // Shutdown leaves the client connected and the second pull pending.
                }),
                { app: { logger: { level: "None" } } },
              ).pipe(Effect.provideContext(services));
              expect(release).toHaveBeenCalledTimes(1);
              expect(interrupted).toHaveBeenCalledTimes(end === "EOF" ? 0 : 1);
            }),
          ).pipe(Effect.timeout("6 seconds")),
        );
      } finally {
        client.abort();
      }
    },
    10_000,
  );
});
