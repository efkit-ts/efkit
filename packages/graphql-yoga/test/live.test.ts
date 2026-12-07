import type { GraphqlContext } from "@efkit/graphql";
import type { RpcAdapterDefinition } from "@efkit/rpc";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { EventModule, Middleware, OnStage } from "@efkit/events";
import { GraphqlOperation, UseGraphql } from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { RpcLifecycle } from "@efkit/rpc";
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
import { runApplication } from "./run-application.js";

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
  ])("%s serves a TypeGraphQL schema through the Efkit lifecycle", async (_name, adapter) => {
    const schema = typeGraphqlSchema();
    expect(printSchema(schema)).toContain("hello(name: String!): Greeting!");
    const server = new Server();
    const listen = vi.spyOn(server, "listen");
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(RpcLifecycle, "guard")
      guard(context: GraphqlContext) {
        expect(context.payload).toEqual({ name: "Efkit" });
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
    @UseModule(EventModule.configure({ middleware: [Stages] }))
    class Root {}
    expect(listen).not.toHaveBeenCalled();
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
                  body: JSON.stringify({ query: '{ hello(name: "Efkit") { text } }' }),
                });
                expect(response.status).toBe(200);
                expect(await response.json()).toEqual({
                  data: { hello: { text: "Hello, Efkit" } },
                });
              });
            }),
          ).pipe(Effect.provideContext(services));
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
          createApplication(Root, {
            app: { logger: { level: "None" } },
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
        Effect.scoped(createApplication(Root)).pipe(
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
          createApplication(Root, {
            app: { logger: { level: "None" } },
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
          createApplication(Root, {
            app: { logger: { level: "None" } },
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
            yield* runApplication(
              Root,
              Effect.gen(function* () {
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
              { app: { logger: { level: "None" } } },
            ).pipe(Effect.provideContext(services));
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
            yield* runApplication(
              Root,
              Effect.gen(function* () {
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
                  await Effect.runPromise(
                    Deferred.await(entered).pipe(Effect.timeout("3 seconds")),
                  );
                  abort.abort();
                  await rejected;
                  await Effect.runPromise(
                    Deferred.await(released).pipe(Effect.timeout("3 seconds")),
                  );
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
        runApplication(Root, Effect.void, {
          app: { logger: { level: "None" } },
        }),
      ).pipe(Effect.provide(NodeHttpServer.layer(() => server, { port: 0 }))),
    );
    expect(server.listening).toBe(false);
    expect(server.listenerCount("request")).toBe(0);
  });
});
import { NodeHttpServer } from "@effect/platform-node";

describe("scoped application test execution", () => {
  it("propagates startup failure without running the body", async () => {
    const failure = new Error("startup failed");
    const body = vi.fn();
    @Module()
    class Root {
      onStartupStart() {
        throw failure;
      }
    }
    await expect(
      Effect.runPromise(
        runApplication(Root, Effect.sync(body), { app: { logger: { level: "None" } } }),
      ),
    ).rejects.toBe(failure);
    expect(body).not.toHaveBeenCalled();
  });

  it.each(["sync", "Promise", "Effect"] as const)(
    "propagates the original %s body failure and disposes the application",
    async (kind) => {
      const failure = new Error("body failed");
      const disposed = vi.fn();
      @Module()
      class Root {
        onShutdownDispose() {
          disposed();
        }
      }
      const body =
        kind === "Effect"
          ? Effect.fail(failure)
          : kind === "Promise"
            ? Effect.promise(() => Promise.reject(failure))
            : Effect.sync(() => {
                throw failure;
              });
      await expect(
        Effect.runPromise(runApplication(Root, body, { app: { logger: { level: "None" } } })),
      ).rejects.toBe(failure);
      expect(disposed).toHaveBeenCalledOnce();
    },
  );

  it("propagates shutdown failure after the body completes", async () => {
    const failure = new Error("shutdown failed");
    const body = vi.fn();
    @Module()
    class Root {
      onShutdownDispose() {
        throw failure;
      }
    }
    let caught: unknown;
    try {
      await Effect.runPromise(
        runApplication(Root, Effect.sync(body), { app: { logger: { level: "None" } } }),
      );
    } catch (error) {
      caught = error;
    }
    expect(body).toHaveBeenCalledOnce();
    expect(caught).toBe(failure);
  });
});
