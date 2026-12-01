import type { EventContext } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { EventModule, Middleware, OnStage } from "@effex/events";
import { RpcModule, UseRpc } from "@effex/rpc";
import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import { Effect, Schema } from "effect";
import { Server } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { TrpcProcedure, trpcServer } from "../src/index.js";

describe("live tRPC", () => {
  it("serves official batched queries and mutations, validates schemas and detaches external listeners", async () => {
    const server = new Server();
    const connection = createToken<Server>("trpc-http");
    const input = Schema.Struct({ name: Schema.String });
    const output = Schema.Struct({ greeting: Schema.String });
    const lifecycle = { before: ["inspect"], after: ["audit"] } as const;
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(lifecycle, "inspect")
      inspect(context: EventContext<unknown, { name: string }>) {
        expect(typeof context.payload?.name).toBe("string");
        stages.push("inspect");
      }

      @OnStage(lifecycle, "audit")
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
    @UseRpc({
      namespace: "greeter",
      server: trpcServer({ connection, port: 0 }),
      handlers: [Hello, Save],
      lifecycle,
    })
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

  it("rejects duplicate RPC namespaces and missing connections before listening", async () => {
    const server = new Server();
    const connection = createToken<Server>("missing-http");
    const listen = vi.spyOn(server, "listen");
    @Module()
    @UseRpc({
      namespace: "duplicate",
      server: trpcServer({ connection: server, port: 0 }),
      handlers: [],
    })
    @UseRpc({
      namespace: "duplicate",
      server: trpcServer({ connection: server, port: 0 }),
      handlers: [],
    })
    class Duplicate {}
    expect(() => RpcModule.getSchemas(Duplicate)).toThrow("registered more than once");
    @Module()
    @UseRpc({ namespace: "missing", server: trpcServer({ connection, port: 0 }), handlers: [] })
    class Missing {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(Missing))),
    ).rejects.toThrow("Missing provider");
    expect(listen).not.toHaveBeenCalled();
    // @ts-expect-error HTTP connections cannot be arbitrary objects.
    expect(() => trpcServer({ connection: {} })).toThrow(TypeError);
    expect(() =>
      UseRpc({
        namespace: "invalid",
        server: trpcServer({ connection: server }),
        handlers: [],
        // @ts-expect-error RPC lifecycle arrays are mandatory.
        lifecycle: { before: [] },
      }),
    ).toThrow("RPC lifecycle must declare");
  });
});
