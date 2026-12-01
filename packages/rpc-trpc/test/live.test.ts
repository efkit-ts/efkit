import type { EventContext } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { EventModule, Middleware, OnStage } from "@effex/events";
import { RpcLifecycle, RpcModule, UseRpc } from "@effex/rpc";
import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import { Effect, Schema } from "effect";
import { Server } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { TrpcProcedure, UseTrpc, trpcServer } from "../src/index.js";

describe("live tRPC", () => {
  it("serves official batched queries and mutations, validates schemas and detaches external listeners", async () => {
    const server = new Server();
    const connection = createToken<Server>("trpc-http");
    const input = Schema.Struct({ name: Schema.String });
    const output = Schema.Struct({ greeting: Schema.String });
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(RpcLifecycle, "guard")
      inspect(context: EventContext<unknown, { name: string }>) {
        expect(typeof context.payload?.name).toBe("string");
        stages.push("inspect");
      }

      @OnStage(RpcLifecycle, "result")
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
    @UseLayer(connection, server)
    @UseRpc({ adapter: trpcServer({ connection, port: 0 }), handlers: [Hello, Save] })
    @UseModule(EventModule.configure(() => ({ middleware: [Stages] })))
    class Root {}
    const listen = vi.spyOn(server, "listen");
    const schemas = RpcModule.getSchemas(Root);
    expect(schemas[0]).toMatchObject({
      protocol: "trpc",
      openapi: "3.1.0",
      paths: { "/hello": {} },
    });
    expect(listen).not.toHaveBeenCalled();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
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

  it("shares one adapter between modules, and rejects missing connections before listening", async () => {
    const server = new Server();
    const connection = createToken<Server>("missing-http");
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
    const shared = trpcServer({ connection: server, port: 0 });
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
          yield* createModuleApplication(Root);
          expect(listen).toHaveBeenCalledOnce();
        }),
      ),
    );
    @Module()
    @UseRpc({ adapter: trpcServer({ connection, port: 0 }), handlers: [] })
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
    @UseTrpc({ connection: server, port: 0, handlers: [Echo] })
    class Root {}
    expect(RpcModule.getSchemas(Root)[0]).toMatchObject({
      protocol: "trpc",
      paths: { "/echo": {} },
    });
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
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

  it("UseTrpc builds its server options from injected dependencies", async () => {
    const server = new Server();
    const Port = createToken<number>("trpc-port");
    const Http = createToken<Server>("trpc-injected-http");
    const input = Schema.Struct({ name: Schema.String });
    @TrpcProcedure({ name: "echo", type: "query", input, output: input })
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        return context.payload;
      }
    }
    @Module()
    @UseLayer({ token: Port, useFactory: () => 0 })
    @UseLayer({ token: Http, useValue: server })
    @UseTrpc({
      handlers: [Echo],
      inject: [Http, Port],
      useFactory: (connection, port) => ({ connection, port }),
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* createModuleApplication(Root);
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
});
