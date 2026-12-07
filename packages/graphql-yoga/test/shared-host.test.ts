import { NodeHttpServer } from "@effect/platform-node";
import { Module } from "@efkit/core";
import { GraphqlOperation, UseGraphql } from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { Get, UseHttp } from "@efkit/http";
import { layer as uws } from "@efkit/http-uws";
import { Procedure, UseTrpc } from "@efkit/rpc-trpc";
import { Payload, Response } from "@efkit/schema/trpc";
import { createTRPCUntypedClient, httpBatchStreamLink } from "@trpc/client";
import { Context, Deferred, Effect, Layer, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { GraphQLObjectType, GraphQLSchema, GraphQLString } from "graphql";
import { createServer } from "node:http";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { yoga } from "../src/index.js";
import { runApplication } from "./run-application.js";

it.each([
  ["Node", () => NodeHttpServer.layer(createServer, { port: 0 })],
  ["uWS", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices)],
])("%s shares one HTTP listener with all RPC adapters", async (_name, serverLayer) => {
  const schema = (field: string) =>
    new GraphQLSchema({
      query: new GraphQLObjectType({ name: "Query", fields: { [field]: { type: GraphQLString } } }),
    });
  @GraphqlOperation({ kind: "query", name: "yoga" })
  class YogaHello {
    handle() {
      return "yoga";
    }
  }
  @GraphqlOperation({ kind: "query", name: "apollo" })
  class ApolloHello {
    handle() {
      return "apollo";
    }
  }
  @Procedure("trpc", "query")
  @Payload(Schema.String)
  @Response(Schema.String)
  class TrpcHello {
    handle() {
      return Effect.sleep("30 millis").pipe(Effect.as("trpc"));
    }
  }
  @Get("/health")
  class Health {
    handle() {
      return HttpServerResponse.text("healthy");
    }
  }
  @Module()
  @UseHttp({ handlers: [Health] })
  @UseGraphql({ adapter: yoga({ schema: schema("yoga"), path: "/yoga" }), handlers: [YogaHello] })
  @UseGraphql({
    adapter: apollo({ schema: schema("apollo"), path: "/apollo" }),
    handlers: [ApolloHello],
  })
  @UseTrpc({ handlers: [TrpcHello] }, { basePath: "/trpc" })
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(serverLayer());
        const server = Context.get(services, HttpServer.HttpServer);
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            const url = HttpServer.formatAddress(server.address);
            yield* Effect.promise(async () => {
              expect((await fetch(`${url}/health`)).status).toBe(200);
              for (const name of ["yoga", "apollo"]) {
                const response = await fetch(`${url}/${name}`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ query: `{ ${name} }` }),
                });
                expect(await response.json()).toEqual({ data: { [name]: name } });
              }
              const response = await fetch(`${url}/trpc/trpc?input=%22hello%22`);
              expect(await response.json()).toMatchObject({ result: { data: "trpc" } });
              const batch = await fetch(
                `${url}/trpc/trpc,trpc?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: "a", 1: "b" }))}`,
              );
              expect(await batch.json()).toEqual([
                { result: { data: "trpc" } },
                { result: { data: "trpc" } },
              ]);
              const client = createTRPCUntypedClient({
                links: [httpBatchStreamLink({ url: `${url}/trpc` })],
              });
              expect(
                await Promise.all([client.query("trpc", "a"), client.query("trpc", "b")]),
              ).toEqual(["trpc", "trpc"]);
              for (const name of ["yoga", "apollo"]) {
                const tooLarge = await fetch(`${url}/${name}`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ query: "x".repeat(1_048_576) }),
                });
                expect(tooLarge.status).toBe(413);
              }
              const json = Buffer.from(JSON.stringify({ query: "{ apollo }" }));
              for (const [encoding, compress] of [
                ["gzip", gzipSync],
                ["deflate", deflateSync],
                ["br", brotliCompressSync],
              ] as const) {
                const compressed = await fetch(`${url}/apollo`, {
                  method: "POST",
                  headers: { "content-type": "application/json", "content-encoding": encoding },
                  body: new Uint8Array(compress(json)),
                });
                expect(await compressed.json()).toEqual({ data: { apollo: "apollo" } });
              }
              const invalid = await fetch(`${url}/apollo`, {
                method: "POST",
                headers: { "content-type": "application/json", "content-encoding": "gzip" },
                body: "invalid gzip",
              });
              expect(invalid.status).toBe(400);
              const oversized = await fetch(`${url}/apollo`, {
                method: "POST",
                headers: { "content-type": "application/json", "content-encoding": "gzip" },
                body: new Uint8Array(gzipSync(JSON.stringify({ query: "x".repeat(1_048_576) }))),
              });
              expect(oversized.status).toBe(413);
            });
          }),
          { app: { logger: { level: "None" } } },
        ).pipe(Effect.provideContext(services));
      }),
    ),
  );
});

it.each([
  ["Node", () => NodeHttpServer.layer(createServer, { port: 0 })],
  ["uWS", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices)],
])("%s supports RPC routes under the owning module's HTTP prefix", async (_host, serverLayer) => {
  const schema = new GraphQLSchema({
    query: new GraphQLObjectType({ name: "Query", fields: { hello: { type: GraphQLString } } }),
  });
  @GraphqlOperation({ kind: "query", name: "hello" })
  class Hello {
    handle() {
      return "hello";
    }
  }
  @Procedure("echo", "query")
  @Payload(Schema.String)
  @Response(Schema.String)
  class Echo {
    handle() {
      return "echo";
    }
  }
  @Module()
  @UseHttp({ handlers: [] }, { server: { url: "/v1" } })
  @UseGraphql({ adapter: yoga({ schema }), handlers: [Hello] })
  @UseTrpc({ handlers: [Echo] })
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(serverLayer());
        const server = Context.get(services, HttpServer.HttpServer);
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            const url = HttpServer.formatAddress(server.address);
            yield* Effect.promise(async () => {
              const graphql = await fetch(`${url}/v1/graphql`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ query: "{ hello }" }),
              });
              expect(await graphql.json()).toEqual({ data: { hello: "hello" } });
              const trpc = await fetch(`${url}/v1/echo?input=%22hello%22`);
              expect(await trpc.json()).toMatchObject({ result: { data: "echo" } });
            });
          }),
          { app: { logger: { level: "None" } } },
        ).pipe(Effect.provideContext(services));
      }),
    ),
  );
});

it.each([
  ["Node", () => NodeHttpServer.layer(createServer, { port: 0 }), "trpc"],
  ["Node", () => NodeHttpServer.layer(createServer, { port: 0 }), "yoga"],
  ["Node", () => NodeHttpServer.layer(createServer, { port: 0 }), "apollo"],
  ["uWS", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices), "trpc"],
  ["uWS", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices), "yoga"],
  ["uWS", () => Layer.merge(uws({ port: 0 }), NodeHttpServer.layerHttpServices), "apollo"],
] as const)(
  "%s interrupts a disconnected %s RPC",
  async (_host, serverLayer, protocol) => {
    const entered = Deferred.makeUnsafe<void>();
    const released = Deferred.makeUnsafe<void>();
    const wait = () =>
      Effect.acquireRelease(Deferred.succeed(entered, undefined), () =>
        Deferred.succeed(released, undefined),
      ).pipe(Effect.andThen(Effect.never));
    @Procedure("wait", "query")
    @Payload(Schema.String)
    @Response(Schema.String)
    class TrpcWait {
      handle() {
        return wait();
      }
    }
    @GraphqlOperation({ kind: "query", name: "wait" })
    class GraphqlWait {
      handle() {
        return wait();
      }
    }
    const schema = new GraphQLSchema({
      query: new GraphQLObjectType({ name: "Query", fields: { wait: { type: GraphQLString } } }),
    });
    @Module()
    class Root {}
    if (protocol === "trpc") {
      UseTrpc({ handlers: [TrpcWait] }, { basePath: "/rpc" })(Root);
    } else {
      UseGraphql({
        adapter: protocol === "yoga" ? yoga({ schema }) : apollo({ schema }),
        handlers: [GraphqlWait],
      })(Root);
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(serverLayer());
          const server = Context.get(services, HttpServer.HttpServer);
          yield* runApplication(
            Root,
            Effect.gen(function* () {
              const url = HttpServer.formatAddress(server.address);
              yield* Effect.promise(async () => {
                const controller = new AbortController();
                const request =
                  protocol === "trpc"
                    ? fetch(`${url}/rpc/wait?input=%22x%22`, { signal: controller.signal })
                    : fetch(`${url}/graphql`, {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ query: "{ wait }" }),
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
