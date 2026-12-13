import type { GraphqlContext } from "@efkit/graphql";
import { NodeHttpServer } from "@effect/platform-node";
import { Module } from "@efkit/core";
import { EventPriority, Middleware, OnStage } from "@efkit/events";
import { Payload, Query, UseGraphql } from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { layer as uws } from "@efkit/http-uws";
import { RpcLifecycle } from "@efkit/rpc";
import { Context, Deferred, Effect, Layer, Schema } from "effect";
import { HttpServer } from "effect/http";
import { createServer } from "node:http";
import { expect, it } from "vitest";
import { yoga } from "../src/index.js";
import { runApplication } from "./run-application.js";

it.each([
  ["Node Yoga", () => NodeHttpServer.layer(createServer, { port: 0 }), yoga],
  ["Node Apollo", () => NodeHttpServer.layer(createServer, { port: 0 }), apollo],
  ["uWS Yoga", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices), yoga],
  ["uWS Apollo", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices), apollo],
] as const)(
  "%s generates and serves a schema from handlers",
  async (_name, serverLayer, adapter) => {
    const input = Schema.Struct({ count: Schema.FiniteFromString }).annotate({
      identifier: "Count",
    });
    const output = Schema.Struct({ count: Schema.FiniteFromString }).annotate({
      identifier: "Result",
    });
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(RpcLifecycle, "guard")
      guard() {
        stages.push("guard");
      }

      @OnStage(RpcLifecycle, "result", { priority: EventPriority.LAST })
      result(context: GraphqlContext) {
        expect(context.result).toEqual({ count: 42 });
        context.result = { count: 43 };
        stages.push("result");
      }
    }
    @Query(output)
    @Payload(input)
    class GetCountResolver {
      handle(context: GraphqlContext<{ count: number }>) {
        stages.push("handle");
        return context.payload;
      }
    }
    @Module()
    @UseGraphql({ adapter: adapter({}), handlers: [GetCountResolver], middleware: [Stages] })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(serverLayer());
          const server = Context.get(services, HttpServer.HttpServer);
          yield* runApplication(
            Root,
            Effect.gen(function* () {
              const url = `${HttpServer.formatAddress(server.address)}/graphql`;
              yield* Effect.promise(async () => {
                const send = async (count: string) =>
                  fetch(url, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      query: `query { GetCount(input: { count: "${count}" }) { count } }`,
                    }),
                  }).then((response) => response.json());
                expect(await send("42")).toEqual({ data: { GetCount: { count: "43" } } });
                expect(await send("invalid")).toHaveProperty("errors");
              });
            }),
            { app: { logger: { level: "None" } } },
          ).pipe(Effect.provideContext(services));
        }),
      ),
    );
    expect(stages).toEqual(["guard", "handle", "result", "guard"]);
  },
);

it.each([
  ["Yoga", yoga],
  ["Apollo", apollo],
] as const)("%s requires schema class instances for encoded responses", async (_name, adapter) => {
  class User extends Schema.Class<User>("User")({ name: Schema.String }) {}
  @Query(User, { name: "echo" })
  @Payload(User)
  class EchoHandler {
    handle(context: GraphqlContext<User>) {
      expect(context.payload).toBeInstanceOf(User);
      return context.payload;
    }
  }
  @Query(User, { name: "valid" })
  class ValidHandler {
    handle() {
      return new User({ name: "Ada" });
    }
  }
  @Query(User, { name: "invalid" })
  class InvalidHandler {
    handle() {
      return { name: "Ada" };
    }
  }
  @Module()
  @UseGraphql({ adapter: adapter({}), handlers: [EchoHandler, ValidHandler, InvalidHandler] })
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(NodeHttpServer.layer(createServer, { port: 0 }));
        const server = Context.get(services, HttpServer.HttpServer);
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            const url = `${HttpServer.formatAddress(server.address)}/graphql`;
            yield* Effect.promise(async () => {
              const send = async (query: string) =>
                fetch(url, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ query }),
                }).then((response) => response.json());
              expect(await send("{ valid { name } }")).toEqual({
                data: { valid: { name: "Ada" } },
              });
              expect(await send('{ echo(input: { name: "Lin" }) { name } }')).toEqual({
                data: { echo: { name: "Lin" } },
              });
              expect(await send("{ invalid { name } }")).toHaveProperty("errors");
            });
          }),
          { app: { logger: { level: "None" } } },
        ).pipe(Effect.provideContext(services));
      }),
    ),
  );
});

it.each([
  ["Yoga", yoga],
  ["Apollo", apollo],
] as const)(
  "%s interrupts a schema-driven request and releases its scope on uWS",
  async (_name, adapter) => {
    const entered = Deferred.makeUnsafe<void>();
    const released = Deferred.makeUnsafe<void>();
    @Query(Schema.String)
    class WaitResolver {
      handle() {
        return Effect.acquireRelease(Deferred.succeed(entered, undefined), () =>
          Deferred.succeed(released, undefined),
        ).pipe(Effect.andThen(Effect.never));
      }
    }
    @Module()
    @UseGraphql({ adapter: adapter({}), handlers: [WaitResolver] })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(
            Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices),
          );
          const server = Context.get(services, HttpServer.HttpServer);
          yield* runApplication(
            Root,
            Effect.gen(function* () {
              yield* Effect.promise(async () => {
                const controller = new AbortController();
                const request = fetch(`${HttpServer.formatAddress(server.address)}/graphql`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ query: "{ Wait }" }),
                  signal: controller.signal,
                });
                const rejected = expect(request).rejects.toThrow();
                await Effect.runPromise(Deferred.await(entered).pipe(Effect.timeout("3 seconds")));
                controller.abort();
                await rejected;
                await Effect.runPromise(Deferred.await(released).pipe(Effect.timeout("3 seconds")));
              });
            }),
            { app: { logger: { level: "None" } } },
          ).pipe(Effect.provideContext(services));
        }),
      ),
    );
  },
  10_000,
);
