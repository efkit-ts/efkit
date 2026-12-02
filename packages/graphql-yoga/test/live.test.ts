import type { GraphqlContext } from "@effex/graphql";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createModuleApplication } from "@effex/app";
import { Module, UseModule } from "@effex/core";
import { EventModule, Middleware, OnStage } from "@effex/events";
import { GraphqlOperation, UseGraphql } from "@effex/graphql";
import { apollo } from "@effex/graphql-apollo";
import { RpcLifecycle } from "@effex/rpc";
import { Deferred, Effect, Layer } from "effect";
import {
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLSchema,
  GraphQLString,
  printSchema,
} from "graphql";
import { Server } from "node:http";
import { buildSchemaSync, getMetadataStorage } from "type-graphql";
import { describe, expect, it, vi } from "vitest";
import { yoga } from "../src/index.js";

function typeGraphqlSchema() {
  class Greeting {
    text = "unused";
  }
  class SchemaResolver {
    hello(_name: string) {
      throw new Error("TypeGraphQL resolver must not run");
    }
  }
  const storage = getMetadataStorage();
  storage.collectObjectMetadata({
    name: "Greeting",
    target: Greeting,
    interfaceClasses: undefined,
    simpleResolvers: true,
  });
  storage.collectClassFieldMetadata({
    target: Greeting,
    name: "text",
    schemaName: "text",
    getType: () => String,
    typeOptions: {},
    description: undefined,
    deprecationReason: undefined,
    complexity: undefined,
  });
  storage.collectResolverClassMetadata({
    target: SchemaResolver,
    getObjectType: () => {
      throw new Error("Not an object resolver");
    },
  });
  storage.collectQueryHandlerMetadata({
    target: SchemaResolver,
    methodName: "hello",
    schemaName: "hello",
    getReturnType: () => Greeting,
    returnTypeOptions: {},
    complexity: undefined,
  });
  storage.collectHandlerParamMetadata({
    kind: "arg",
    target: SchemaResolver,
    methodName: "hello",
    index: 0,
    name: "name",
    getType: () => String,
    typeOptions: {},
    validateSettings: undefined,
    validateFn: undefined,
    description: undefined,
    deprecationReason: undefined,
  });
  try {
    return buildSchemaSync({ resolvers: [SchemaResolver], validate: false });
  } finally {
    storage.clear();
  }
}

describe("GraphQL RPC adapters", () => {
  it.each([
    ["Yoga", (schema: GraphQLSchema) => yoga({ schema, replaceResolvers: true })],
    ["Apollo", (schema: GraphQLSchema) => apollo({ schema, replaceResolvers: true })],
  ])("%s serves a TypeGraphQL schema through the Effex lifecycle", async (_name, adapter) => {
    const schema = typeGraphqlSchema();
    expect(printSchema(schema)).toContain("hello(name: String!): Greeting!");
    const server = new Server();
    const listen = vi.spyOn(server, "listen");
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(RpcLifecycle, "guard")
      guard(context: GraphqlContext) {
        expect(context.payload).toEqual({ name: "Effex" });
        stages.push("guard");
      }

      @OnStage(RpcLifecycle, "result")
      result() {
        stages.push("result");
      }
    }
    @GraphqlOperation({ kind: "query", name: "hello" })
    class Hello {
      handle(context: GraphqlContext<{ name: string }>) {
        stages.push("handler");
        return { text: `Hello, ${context.payload.name}` };
      }
    }
    @Module()
    @UseGraphql({ adapter: adapter(schema), handlers: [Hello] })
    @UseModule(EventModule.configure(() => ({ middleware: [Stages] })))
    class Root {}
    expect(listen).not.toHaveBeenCalled();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* createModuleApplication(Root).pipe(Effect.provideContext(services));
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          yield* Effect.promise(async () => {
            const response = await fetch(`http://127.0.0.1:${address.port}/graphql`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ query: '{ hello(name: "Effex") { text } }' }),
            });
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ data: { hello: { text: "Hello, Effex" } } });
          });
        }),
      ),
    );
    expect(stages).toEqual(["guard", "handler", "result"]);
    expect(server.listening).toBe(false);
    expect(server.listenerCount("request")).toBe(0);
  });

  it("rejects handlers that do not match the supplied schema before listening", async () => {
    const schema = new GraphQLSchema({
      query: new GraphQLObjectType({ name: "Query", fields: { hello: { type: GraphQLString } } }),
    });
    const server = new Server();
    const listen = vi.spyOn(server, "listen");
    @GraphqlOperation({ kind: "query", name: "missing" })
    class Missing {
      handle() {
        return "unused";
      }
    }
    @Module()
    @UseGraphql({ adapter: yoga({ schema }), handlers: [Missing] })
    class Root {}
    let failure: unknown;
    try {
      await Effect.runPromise(
        Effect.scoped(
          createModuleApplication(Root, {
            config: { logger: { level: "None" } },
          }),
        ).pipe(Effect.provide(NodeHttpServer.layer(() => server, { port: 0 }))),
      );
    } catch (error) {
      failure = error;
    }
    expect(failure instanceof AggregateError ? failure.errors : [failure]).toContainEqual(
      expect.objectContaining({ message: 'GraphQL query "missing" is not in the schema' }),
    );
    expect(listen).toHaveBeenCalledOnce();
    expect(server.listening).toBe(false);
  });

  it("requires a declared operation for every handler", () => {
    class Plain {
      handle() {}
    }
    const adapter: RpcAdapterDefinition = yoga({
      schema: typeGraphqlSchema(),
    });
    expect(() => UseGraphql({ adapter, handlers: [Plain] })).not.toThrow();
    @Module()
    @UseGraphql({ adapter, handlers: [Plain] })
    class Root {}
    return expect(
      Effect.runPromise(
        Effect.scoped(createModuleApplication(Root)).pipe(
          Effect.provide(NodeHttpServer.layer(() => new Server(), { port: 0 })),
        ),
      ),
    ).rejects.toThrow("registered RPC handler");
  });

  it("refuses to replace a schema resolver without explicit consent", async () => {
    const schema = typeGraphqlSchema();
    const server = new Server();
    @GraphqlOperation({ kind: "query", name: "hello" })
    class Hello {
      handle() {
        return "hello";
      }
    }
    @Module()
    @UseGraphql({ adapter: yoga({ schema }), handlers: [Hello] })
    class Root {}
    let failure: unknown;
    try {
      await Effect.runPromise(
        Effect.scoped(
          createModuleApplication(Root, {
            config: { logger: { level: "None" } },
          }),
        ).pipe(Effect.provide(NodeHttpServer.layer(() => server, { port: 0 }))),
      );
    } catch (error) {
      failure = error;
    }
    expect(failure instanceof AggregateError ? failure.errors : [failure]).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("set replaceResolvers") }),
    );
    expect(server.listening).toBe(false);
  });

  it("rejects malformed resolver-replacement options", async () => {
    const schema = typeGraphqlSchema();
    const server = new Server();
    @GraphqlOperation({ kind: "query", name: "hello" })
    class Hello {
      handle() {
        return { text: "hello" };
      }
    }
    @Module()
    @UseGraphql({
      // @ts-expect-error A non-boolean cannot authorize resolver replacement.
      adapter: yoga({ schema, replaceResolvers: "yes" }),
      handlers: [Hello],
    })
    class Root {}
    let failure: unknown;
    try {
      await Effect.runPromise(
        Effect.scoped(
          createModuleApplication(Root, {
            config: { logger: { level: "None" } },
          }),
        ).pipe(Effect.provide(NodeHttpServer.layer(() => server, { port: 0 }))),
      );
    } catch (error) {
      failure = error;
    }
    expect(failure instanceof AggregateError ? failure.errors : [failure]).toContainEqual(
      expect.objectContaining({ message: "GraphQL replaceResolvers must be a boolean" }),
    );
    expect(server.listening).toBe(false);
  });

  it.each([
    ["Yoga", (schema: GraphQLSchema) => yoga({ schema })],
    ["Apollo", (schema: GraphQLSchema) => apollo({ schema })],
  ])(
    "%s validates arguments and dispatches mutations and concurrent queries",
    async (_name, adapter) => {
      const schema = new GraphQLSchema({
        query: new GraphQLObjectType({
          name: "Query",
          fields: {
            hello: {
              type: GraphQLString,
              args: { name: { type: new GraphQLNonNull(GraphQLString) } },
            },
          },
        }),
        mutation: new GraphQLObjectType({
          name: "Mutation",
          fields: {
            save: {
              type: GraphQLString,
              args: { name: { type: new GraphQLNonNull(GraphQLString) } },
            },
          },
        }),
      });
      const server = new Server();
      const handled: string[] = [];
      @GraphqlOperation({ kind: "query", name: "hello" })
      class Hello {
        handle(context: GraphqlContext<{ name: string }>) {
          handled.push(context.payload.name);
          return `Hello ${context.payload.name}`;
        }
      }
      @GraphqlOperation({ kind: "mutation", name: "save" })
      class Save {
        handle(context: GraphqlContext<{ name: string }>) {
          return `Saved ${context.payload.name}`;
        }
      }
      @Module()
      @UseGraphql({ adapter: adapter(schema), handlers: [Hello, Save] })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
            yield* createModuleApplication(Root, { config: { logger: { level: "None" } } }).pipe(
              Effect.provideContext(services),
            );
            const address = server.address();
            if (!address || typeof address === "string") {
              throw new Error("Expected TCP address");
            }
            yield* Effect.promise(async () => {
              const request = async (query: string) => {
                const response = await fetch(`http://127.0.0.1:${address.port}/graphql`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ query }),
                });
                return response.json();
              };
              expect(
                await Promise.all([
                  request('{ hello(name: "Ada") }'),
                  request('{ hello(name: "Lin") }'),
                ]),
              ).toEqual([{ data: { hello: "Hello Ada" } }, { data: { hello: "Hello Lin" } }]);
              expect(await request('mutation { save(name: "Ada") }')).toEqual({
                data: { save: "Saved Ada" },
              });
              expect(await request("{ hello(name: 42) }")).toHaveProperty("errors");
            });
          }),
        ),
      );
      expect(handled.sort()).toEqual(["Ada", "Lin"]);
    },
  );

  it.each([
    ["Yoga", (schema: GraphQLSchema) => yoga({ schema })],
    ["Apollo", (schema: GraphQLSchema) => apollo({ schema })],
  ])(
    "%s interrupts a disconnected request and releases its scope",
    async (_name, adapter) => {
      const entered = Deferred.makeUnsafe<void>();
      const released = Deferred.makeUnsafe<void>();
      const schema = new GraphQLSchema({
        query: new GraphQLObjectType({ name: "Query", fields: { wait: { type: GraphQLString } } }),
      });
      const server = new Server();
      @GraphqlOperation({ kind: "query", name: "wait" })
      class Wait {
        handle() {
          return Effect.acquireRelease(Deferred.succeed(entered, undefined), () =>
            Deferred.succeed(released, undefined),
          ).pipe(Effect.andThen(Effect.never));
        }
      }
      @Module()
      @UseGraphql({ adapter: adapter(schema), handlers: [Wait] })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
            yield* createModuleApplication(Root, { config: { logger: { level: "None" } } }).pipe(
              Effect.provideContext(services),
            );
            const address = server.address();
            if (!address || typeof address === "string") {
              throw new Error("Expected TCP address");
            }
            yield* Effect.promise(async () => {
              const abort = new AbortController();
              const request = fetch(`http://127.0.0.1:${address.port}/graphql`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ query: "{ wait }" }),
                signal: abort.signal,
              });
              const rejected = expect(request).rejects.toThrow();
              await Effect.runPromise(Deferred.await(entered).pipe(Effect.timeout("3 seconds")));
              abort.abort();
              await rejected;
              await Effect.runPromise(Deferred.await(released).pipe(Effect.timeout("3 seconds")));
            });
          }),
        ),
      );
    },
    10_000,
  );

  it.each([
    ["Yoga", (schema: GraphQLSchema) => yoga({ schema })],
    ["Apollo", (schema: GraphQLSchema) => apollo({ schema })],
  ])("%s releases the host-owned HTTP server", async (_name, adapter) => {
    const schema = new GraphQLSchema({
      query: new GraphQLObjectType({ name: "Query", fields: { hello: { type: GraphQLString } } }),
    });
    const server = new Server();
    @GraphqlOperation({ kind: "query", name: "hello" })
    class Hello {
      handle() {
        return "hello";
      }
    }
    @Module()
    @UseGraphql({ adapter: adapter(schema), handlers: [Hello] })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        createModuleApplication(Root, {
          config: { logger: { level: "None" } },
        }),
      ).pipe(Effect.provide(NodeHttpServer.layer(() => server, { port: 0 }))),
    );
    expect(server.listening).toBe(false);
    expect(server.listenerCount("request")).toBe(0);
  });
});
import { NodeHttpServer } from "@effect/platform-node";
