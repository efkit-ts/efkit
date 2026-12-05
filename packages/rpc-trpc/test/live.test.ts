import type { EventContext } from "@efkit/events";
import { createModuleApplication } from "@efkit/app";
import { Module, UseModule, createToken } from "@efkit/core";
import { EventModule, EventPriority, Middleware, OnStage } from "@efkit/events";
import { RpcLifecycle, UseRpc } from "@efkit/rpc";
import { createTRPCUntypedClient, httpBatchLink, httpBatchStreamLink } from "@trpc/client";
import { Effect, Layer, Schema } from "effect";
import { Server } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { TrpcAdapter, TrpcProcedure, UseTrpc, trpcServer } from "../src/index.js";

describe("live tRPC", () => {
  it("serves official batched queries and mutations, validates schemas and closes the host", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    const output = Schema.Struct({ greeting: Schema.String });
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(RpcLifecycle, "guard", { priority: EventPriority.FIRST })
      inspect(context: EventContext<unknown, { name: string }>) {
        expect(typeof context.payload?.name).toBe("string");
        stages.push("inspect");
      }

      @OnStage(RpcLifecycle, "result", { priority: EventPriority.LAST })
      audit() {
        stages.push("audit");
      }
    }
    @TrpcProcedure({ name: "hello", type: "query", input, output })
    class Hello {
      handle(context: EventContext<unknown, { name: string }>) {
        return Effect.succeed({ greeting: `Hello ${context.payload!.name}` });
      }
    }
    @TrpcProcedure({ name: "save", type: "mutation", input, output })
    class Save {
      async handle(context: EventContext<unknown, { name: string }>) {
        return { greeting: `Saved ${context.payload!.name}` };
      }
    }
    @Module()
    @UseRpc({ adapter: trpcServer(), handlers: [Hello, Save] })
    @UseModule(EventModule.configure({ middleware: [Stages] }))
    class Root {}
    const listen = vi.spyOn(server, "listen");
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
          const client = createTRPCUntypedClient({
            links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
          });
          yield* Effect.promise(async () => {
            expect(
              await Promise.all([
                client.query("hello", { name: "Ada" }),
                client.query("hello", { name: "Lin" }),
              ]),
            ).toEqual([{ greeting: "Hello Ada" }, { greeting: "Hello Lin" }]);
            expect(await client.mutation("save", { name: "Ada" })).toEqual({
              greeting: "Saved Ada",
            });
            await expect(client.query("hello", { name: 42 })).rejects.toThrow();
          });
        }),
      ),
    );
    expect(server.listening).toBe(false);
    expect(server.listenerCount("request")).toBe(0);
    expect(stages.filter((stage) => stage === "inspect")).toHaveLength(3);
    expect(stages.filter((stage) => stage === "audit")).toHaveLength(3);
  });

  it("shares one adapter between modules and rejects missing providers", async () => {
    const server = new Server();
    const missing = createToken<TrpcAdapter>("missing-adapter");
    const listen = vi.spyOn(server, "listen");
    const input = Schema.Struct({ name: Schema.String });
    @TrpcProcedure({ name: "one", type: "query", input, output: input })
    class One {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @TrpcProcedure({ name: "two", type: "query", input, output: input })
    class Two {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    const shared = trpcServer();
    @Module()
    @UseRpc({ adapter: shared, handlers: [] })
    class Listener {}
    @Module()
    @UseModule(Listener)
    @UseRpc({ adapter: shared.token, handlers: [One] })
    class First {}
    @Module()
    @UseModule(Listener)
    @UseRpc({ adapter: shared.token, handlers: [Two] })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* createModuleApplication(Root).pipe(Effect.provideContext(services));
          expect(listen).toHaveBeenCalledOnce();
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          const client = createTRPCUntypedClient({
            links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
          });
          expect(
            yield* Effect.promise(() =>
              Promise.all([
                client.query("one", { name: "Ada" }),
                client.query("two", { name: "Lin" }),
              ]),
            ),
          ).toEqual([{ name: "Ada" }, { name: "Lin" }]);
        }),
      ),
    );
    @Module()
    @UseRpc({ adapter: missing, handlers: [] })
    class Missing {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(Missing))),
    ).rejects.toThrow("Missing provider");
    expect(listen).toHaveBeenCalledOnce();
    // @ts-expect-error HTTP connections cannot be arbitrary objects.
    expect(() => trpcServer({ connection: {} })).toThrow(TypeError);
    // @ts-expect-error An adapter is required.
    expect(() => UseRpc({ handlers: [] })).toThrow("requires an adapter");
  });

  it("UseTrpc is UseRpc with the server options inline", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    @TrpcProcedure({ name: "echo", type: "query", input, output: input })
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseTrpc({ handlers: [Echo] })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* createModuleApplication(Root).pipe(Effect.provideContext(services));
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          const client = createTRPCUntypedClient({
            links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
          });
          expect(yield* Effect.promise(() => client.query("echo", { name: "Ada" }))).toEqual({
            name: "Ada",
          });
        }),
      ),
    );
  });

  it("serves procedures under the configured base path", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    @TrpcProcedure({ name: "echo", type: "query", input, output: input })
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseTrpc(
      {
        handlers: [Echo],
      },
      {
        basePath: "/api",
      },
    )
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* createModuleApplication(Root).pipe(Effect.provideContext(services));
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          const client = createTRPCUntypedClient({
            links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}/api` })],
          });
          expect(yield* Effect.promise(() => client.query("echo", { name: "Ada" }))).toEqual({
            name: "Ada",
          });
        }),
      ),
    );
  });

  it("keeps streamed batches alive until their responses are consumed", async () => {
    const server = new Server();
    @TrpcProcedure({ name: "slow", type: "query", input: Schema.String, output: Schema.String })
    class Slow {
      handle(context: EventContext<unknown, string>) {
        return Effect.sleep("30 millis").pipe(Effect.as(context.payload!));
      }
    }
    @Module()
    @UseTrpc({ handlers: [Slow] })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* createModuleApplication(Root).pipe(Effect.provideContext(services));
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          const client = createTRPCUntypedClient({
            links: [httpBatchStreamLink({ url: `http://127.0.0.1:${address.port}` })],
          });
          expect(
            yield* Effect.promise(() =>
              Promise.all([client.query("slow", "one"), client.query("slow", "two")]),
            ),
          ).toEqual(["one", "two"]);
        }),
      ),
    );
  });

  it("decodes and encodes schemas inside the existing RPC middleware lifecycle", async () => {
    const server = new Server();
    const model = Schema.Struct({ count: Schema.FiniteFromString });
    const stages: string[] = [];
    @Middleware()
    class Inspect {
      @OnStage(RpcLifecycle, "guard", { priority: EventPriority.FIRST })
      guard(context: EventContext<unknown, { count: number }>) {
        expect(context.payload).toEqual({ count: 42 });
        stages.push("guard");
      }

      @OnStage(RpcLifecycle, "result", { priority: EventPriority.LAST })
      result(context: EventContext) {
        expect(context.result).toEqual({ count: 42 });
        context.result = { count: 43 };
        stages.push("result");
      }
    }
    @TrpcProcedure({ name: "convert", type: "query", input: model, output: model })
    class Convert {
      handle(context: EventContext<unknown, { count: number }>) {
        return context.payload;
      }
    }
    @Module()
    @UseTrpc({ handlers: [Convert], middleware: [Inspect] })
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
          const client = createTRPCUntypedClient({
            links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
          });
          expect(yield* Effect.promise(() => client.query("convert", { count: "42" }))).toEqual({
            count: "43",
          });
          yield* Effect.promise(() =>
            expect(client.query("convert", { count: "invalid" })).rejects.toThrow(),
          );
        }),
      ),
    );
    expect(stages).toEqual(["guard", "result"]);
  });
});
import { NodeHttpServer } from "@effect/platform-node";
