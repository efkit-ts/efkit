import type { EventContext } from "@efkit/events";
import { NodeHttpServer } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { RpcLifecycle } from "@efkit/rpc";
import { Procedure, UseTrpc } from "@efkit/rpc-trpc";
import { Payload, Response } from "@efkit/schema/trpc";
import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import { Deferred, Effect, Layer, Schema } from "effect";
import { Server } from "node:http";
import { describe, expect, it } from "vitest";
import { RateLimit, UseRateLimiter } from "../src/index.js";
import { runBackground } from "./run-background.js";

describe("tRPC rate limiting", () => {
  it("does not charge invalid decoded payloads and reports exhaustion as INTERNAL_SERVER_ERROR", async () => {
    const server = new Server();
    const input = Schema.Struct({ name: Schema.String });
    let keys = 0;
    let calls = 0;
    const done = Deferred.makeUnsafe<void>();
    @Procedure("echo", "query")
    @Payload(input)
    @Response(input)
    @RateLimit({
      lifecycle: RpcLifecycle,
      namespace: "trpc",
      limit: 1,
      windowMs: 60_000,
      key: () => {
        keys++;
        return "client";
      },
    })
    class Echo {
      handle(context: EventContext<unknown, { name: string }>) {
        calls++;
        return context.payload;
      }
    }
    @Module()
    @UseRateLimiter()
    @UseTrpc({ handlers: [Echo] })
    class Root {
      onApplicationExecute() {
        return Effect.gen(function* () {
          const address = server.address();
          if (!address || typeof address === "string") {
            throw new Error("Expected TCP address");
          }
          const client = createTRPCUntypedClient({
            links: [httpBatchLink({ url: `http://127.0.0.1:${address.port}` })],
          });
          yield* Effect.promise(async () => {
            await expect(client.query("echo", { name: 42 })).rejects.toThrow();
            expect(keys).toBe(0);
            expect(await client.query("echo", { name: "Ada" })).toEqual({ name: "Ada" });
            expect(keys).toBe(1);
            await expect(client.query("echo", { name: "Lin" })).rejects.toMatchObject({
              data: { code: "INTERNAL_SERVER_ERROR" },
            });
            expect(keys).toBe(2);
            expect(calls).toBe(1);
          });
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
          yield* runBackground(
            createApplication(Root, { app: { logger: { level: "None" } } }).pipe(
              Effect.provideContext(services),
            ),
            done,
          );
        }),
      ),
    );
    expect(server.listening).toBe(false);
  });
});
