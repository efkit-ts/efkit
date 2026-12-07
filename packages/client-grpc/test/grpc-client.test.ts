import type { ModuleContext } from "@efkit/core";
import type { MiddlewareEntry } from "@efkit/events";
import type { ServiceError } from "@grpc/grpc-js";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import {
  Server,
  ServerCredentials,
  credentials,
  loadPackageDefinition,
  status,
} from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { Deferred, Effect, Exit, Fiber } from "effect";
import { fileURLToPath } from "node:url";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { GrpcCallContext, GrpcClient } from "../src/index.js";
import type { ProtoGrpcType } from "./generated/greeter.js";
import type { GreeterClient, GreeterHandlers } from "./generated/greeter/v1/Greeter.js";
import type { HelloReply__Output } from "./generated/greeter/v1/HelloReply.js";
import { grpcClient } from "../src/index.js";

// `generated/` is the output of `proto-loader-gen-types` for `greeter.proto`; the types below are
// inferred from it, and the runtime definitions come from loading the same proto.
const proto = loadPackageDefinition(
  loadSync(fileURLToPath(new URL("./greeter.proto", import.meta.url))),
) as unknown as ProtoGrpcType;
const Greeter = proto.greeter.v1.Greeter;
type GreeterEffects = GrpcClient<GreeterClient>;

/** A real gRPC server: replies with a greeting and the `authorization` metadata it received. */
function greeter() {
  const cancelled = Deferred.makeUnsafe<void>();
  const servers: Server[] = [];
  const handlers: GreeterHandlers = {
    SayHello: (call, reply) => {
      const name = call.request.name ?? "";
      if (name === "slow") {
        call.on("cancelled", () => Deferred.doneUnsafe(cancelled, Effect.void));
        return;
      }
      if (name === "fail") {
        reply({ code: status.PERMISSION_DENIED, details: "no" });
        return;
      }
      const authorization = call.metadata.get("authorization")[0]?.toString();
      reply(null, { greeting: `Hello ${name} (${authorization ?? "anonymous"})` });
    },
    Count: (call, reply) => reply(null, { total: call.request.words?.length ?? 0 }),
    Watch: (call) => call.end(),
    Upload: (_call, reply) => reply(null, { greeting: "uploaded" }),
  };
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ address: string; cancelled: Deferred.Deferred<void> }>((resolve, reject) => {
          const server = new Server();
          servers.push(server);
          server.addService(Greeter.service, handlers);
          server.bindAsync("127.0.0.1:0", ServerCredentials.createInsecure(), (error, port) =>
            error ? reject(error) : resolve({ address: `127.0.0.1:${port}`, cancelled }),
          );
        }),
    ),
    () => Effect.sync(() => servers.forEach((server) => server.forceShutdown())),
  );
}

const Token = createToken<GreeterEffects>("greeter");

function clientOf(
  address: string,
  execute: (client: GreeterEffects) => Effect.Effect<unknown, unknown>,
  middleware?: readonly MiddlewareEntry[],
) {
  @Module()
  @UseClient({
    token: Token,
    client: grpcClient({ client: Greeter, address, credentials: credentials.createInsecure() }),
    ...(middleware ? { middleware } : {}),
  })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module.get(Token));
    }
  }
  return createApplication(Root);
}

describe("gRPC client", () => {
  it("infers its types from the generated client: unary methods only, typed request and reply", () => {
    expectTypeOf<keyof GreeterEffects>().toEqualTypeOf<
      "SayHello" | "sayHello" | "Count" | "count"
    >();
    expectTypeOf<GreeterEffects["SayHello"]>().returns.toEqualTypeOf<
      Effect.Effect<HelloReply__Output, ServiceError>
    >();
    expectTypeOf<GreeterEffects["Count"]>().returns.toEqualTypeOf<
      Effect.Effect<{ total?: number }, ServiceError>
    >();
    // Type-checked, never called.
    const misuse = (client: GreeterEffects) => [
      // @ts-expect-error The request must match the generated request type.
      client.SayHello({ nam: "Ada" }),
      // @ts-expect-error Streaming methods are not part of the client.
      client.Watch({ name: "Ada" }),
      // @ts-expect-error A method the service does not declare.
      client.Missing({}),
    ];
    expect(misuse).toBeTypeOf("function");
    expect(() =>
      grpcClient({
        client: class extends Greeter {},
        address: "x",
        credentials: credentials.createInsecure(),
      }),
    ).not.toThrow();
  });

  it("completes unary calls through UseClient and surfaces a server error with its status", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { address } = yield* greeter();
          yield* clientOf(address, (client) =>
            Effect.gen(function* () {
              expect(yield* client.SayHello({ name: "Ada" })).toEqual({
                greeting: "Hello Ada (anonymous)",
              });
              expect(yield* client.Count({ words: ["a", "b", "c"] })).toEqual({ total: 3 });
              const failure = yield* Effect.flip(client.SayHello({ name: "fail" }));
              expect(failure.code).toBe(status.PERMISSION_DENIED);
            }),
          );
        }),
      ),
    );
  });

  it("runs the same lifecycle stages as the fetch client and lets middleware rewrite the call", async () => {
    const stages: string[] = [];
    @Middleware()
    class Stages {
      @OnStage(ClientLifecycle, "auth")
      auth(context: GrpcCallContext) {
        stages.push("auth");
        context.request = { ...context.request, metadata: { authorization: "Bearer t" } };
      }

      @OnStage(ClientLifecycle, "envelope")
      envelope(context: GrpcCallContext) {
        stages.push("envelope");
        context.request = { ...context.request, message: { name: "Grace" } };
      }

      @OnStage(ClientLifecycle, "result")
      result(context: GrpcCallContext) {
        stages.push("result");
        context.result = {
          greeting: (context.result as HelloReply__Output).greeting?.toUpperCase(),
        };
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { address } = yield* greeter();
          yield* clientOf(
            address,
            (client) =>
              Effect.gen(function* () {
                expect(yield* client.SayHello({ name: "Ada" })).toEqual({
                  greeting: "HELLO GRACE (BEARER T)",
                });
              }),
            [Stages],
          );
        }),
      ),
    );
    expect(stages).toEqual(["auth", "envelope", "result"]);
  });

  it("cancels the call when interrupted, and fails a call that exceeds its timeout", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { address, cancelled } = yield* greeter();
          yield* clientOf(address, (client) =>
            Effect.gen(function* () {
              const fiber = yield* Effect.forkChild(client.SayHello({ name: "slow" }));
              yield* Effect.sleep("50 millis");
              yield* Fiber.interrupt(fiber);
              yield* Deferred.await(cancelled).pipe(Effect.timeout("2 seconds"));
              const exit = yield* Effect.exit(
                client.SayHello({ name: "slow" }, { timeout: "100 millis" }),
              );
              expect(Exit.isFailure(exit)).toBe(true);
              const failure = yield* Effect.flip(
                client.SayHello({ name: "slow" }, { timeout: "100 millis" }),
              );
              expect(failure.code).toBe(status.DEADLINE_EXCEEDED);
            }),
          );
        }),
      ),
    );
  });
});
