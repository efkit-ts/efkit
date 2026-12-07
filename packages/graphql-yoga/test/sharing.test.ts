import type { GraphqlContext } from "@efkit/graphql";
import { Module, UseModule } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { GraphqlOperation, Query, UseGraphql } from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { RpcLifecycle } from "@efkit/rpc";
import { Effect, Layer, Schema } from "effect";
import { GraphQLObjectType, GraphQLSchema, GraphQLString } from "graphql";
import { Server } from "node:http";
import { expect, it, vi } from "vitest";
import { yoga } from "../src/index.js";
import { runApplication } from "./run-application.js";

it.each([
  ["Yoga", (schema: GraphQLSchema) => yoga({ schema })],
  ["Apollo", (schema: GraphQLSchema) => apollo({ schema })],
])("%s shares one listener while preserving handler ownership", async (_name, createAdapter) => {
  const schema = new GraphQLSchema({
    query: new GraphQLObjectType({
      name: "Query",
      fields: { first: { type: GraphQLString }, second: { type: GraphQLString } },
    }),
  });
  const server = new Server();
  const listen = vi.spyOn(server, "listen");
  const adapter = createAdapter(schema);
  const owners: string[] = [];
  @Middleware()
  class FirstMiddleware {
    @OnStage(RpcLifecycle, "guard")
    guard(context: GraphqlContext) {
      owners.push(context.metadata.module?.name ?? "missing");
    }
  }
  @GraphqlOperation({ kind: "query", name: "first" })
  class FirstHandler {
    handle() {
      return "one";
    }
  }
  @GraphqlOperation({ kind: "query", name: "second" })
  class SecondHandler {
    handle() {
      return "two";
    }
  }
  @Module()
  @UseGraphql({ adapter, handlers: [] })
  class Listener {}
  @Module()
  @UseModule(Listener)
  @UseGraphql({ adapter: adapter.token, handlers: [FirstHandler], middleware: [FirstMiddleware] })
  class FirstModule {}
  @Module()
  @UseModule(Listener)
  @UseGraphql({ adapter: adapter.token, handlers: [SecondHandler] })
  class SecondModule {}
  @Module()
  @UseModule(FirstModule)
  @UseModule(SecondModule)
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            const address = server.address();
            if (!address || typeof address === "string") {
              throw new Error("Expected TCP address");
            }
            yield* Effect.promise(async () => {
              const response = await fetch(`http://127.0.0.1:${address.port}/graphql`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ query: "{ first second }" }),
              });
              expect(await response.json()).toEqual({ data: { first: "one", second: "two" } });
            });
            expect(listen).toHaveBeenCalledOnce();
          }),
          { app: { logger: { level: "None" } } },
        ).pipe(Effect.provideContext(services));
      }),
    ),
  );
  expect(owners).toEqual(["FirstModule"]);
  expect(server.listening).toBe(false);
  expect(server.listenerCount("request")).toBe(0);
});

it.each([
  ["Yoga", yoga],
  ["Apollo", apollo],
] as const)(
  "%s derives one schema from registrations in different modules",
  async (_name, makeAdapter) => {
    const adapter = makeAdapter({});
    @Query(Schema.String)
    class FirstResolver {
      handle() {
        return "one";
      }
    }
    @Query(Schema.String)
    class SecondResolver {
      handle() {
        return "two";
      }
    }
    @Module()
    @UseGraphql({ adapter, handlers: [] })
    class Listener {}
    @Module()
    @UseModule(Listener)
    @UseGraphql({ adapter: adapter.token, handlers: [FirstResolver] })
    class First {}
    @Module()
    @UseModule(Listener)
    @UseGraphql({ adapter: adapter.token, handlers: [SecondResolver] })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    const server = new Server();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* runApplication(
            Root,
            Effect.gen(function* () {
              const address = server.address();
              if (!address || typeof address === "string") {
                throw new Error("Expected TCP address");
              }
              const response = yield* Effect.promise(() =>
                fetch(`http://127.0.0.1:${address.port}/graphql`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ query: "{ First Second }" }),
                }),
              );
              expect(yield* Effect.promise(() => response.json())).toEqual({
                data: { First: "one", Second: "two" },
              });
            }),
            { app: { logger: { level: "None" } } },
          ).pipe(Effect.provideContext(services));
        }),
      ),
    );
  },
);
import { NodeHttpServer } from "@effect/platform-node";
