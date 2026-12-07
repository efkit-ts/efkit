import type { GrpcEventContext } from "@efkit/rpc-grpc";
import type { ServiceError } from "@grpc/grpc-js";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { RpcLifecycle, UseRpc } from "@efkit/rpc";
import { defineMessage, grpcServer, Unary } from "@efkit/rpc-grpc";
import { Payload, Response } from "@efkit/schema/grpc";
import { Client, credentials, Metadata, ServerCredentials, status } from "@grpc/grpc-js";
import { Deferred, Effect } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RateLimit, UseRateLimiter } from "../src/index.js";
import { runBackground } from "./run-background.js";

const Request = defineMessage({
  name: "Request",
  fields: { name: { number: 1, type: "string" } },
});
const Reply = defineMessage({
  name: "Reply",
  fields: { greeting: { number: 1, type: "string" } },
});

function invoke(client: Client, payload: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    client.makeUnaryRequest(
      "/demo.Greeter/Say",
      (bytes: Buffer) => bytes,
      (bytes) => bytes,
      payload,
      new Metadata(),
      { deadline: Date.now() + 3000 },
      (error: ServiceError | null, reply?: Buffer) => (error ? reject(error) : resolve(reply!)),
    );
  });
}

describe("gRPC rate limiting", () => {
  it("maps exhaustion to INTERNAL without invoking the handler again", async () => {
    const directory = mkdtempSync(join(tmpdir(), "efkit-rate-grpc-"));
    const address = `unix:${join(directory, "server.sock")}`;
    let calls = 0;
    let keys = 0;
    const done = Deferred.makeUnsafe<void>();
    @Unary({ service: "demo.Greeter", rpc: "Say" })
    @Payload(Request)
    @Response(Reply)
    @RateLimit({
      lifecycle: RpcLifecycle,
      namespace: "grpc",
      limit: 1,
      windowMs: 60_000,
      key: () => {
        keys++;
        return "client";
      },
    })
    class Say {
      handle(context: GrpcEventContext<typeof Request>) {
        calls++;
        return { greeting: `Hello ${context.payload.data.name}` };
      }
    }
    @Module()
    @UseRateLimiter()
    @UseRpc({
      adapter: grpcServer({ address, credentials: ServerCredentials.createInsecure() }),
      handlers: [Say],
    })
    class Root {
      onApplicationExecute() {
        return Effect.scoped(
          Effect.gen(function* () {
            const client = yield* Effect.acquireRelease(
              Effect.sync(() => new Client(address, credentials.createInsecure())),
              (native) => Effect.sync(() => native.close()),
            );
            yield* Effect.promise(async () => {
              const request = Buffer.from([0x0a, 0x03, ...Buffer.from("Ada")]);
              expect(await invoke(client, request)).toEqual(
                Buffer.from([0x0a, 0x09, ...Buffer.from("Hello Ada")]),
              );
              expect(keys).toBe(1);
              expect(calls).toBe(1);
              await expect(invoke(client, request)).rejects.toMatchObject({
                code: status.INTERNAL,
              });
              expect(keys).toBe(2);
              expect(calls).toBe(1);
            });
            yield* Deferred.succeed(done, undefined);
          }),
        );
      }
    }
    try {
      await Effect.runPromise(
        runBackground(createApplication(Root, { app: { logger: { level: "None" } } }), done),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
