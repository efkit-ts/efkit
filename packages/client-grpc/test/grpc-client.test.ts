import type { MiddlewareEntry } from "@effex/events";
import type {
  ServerUnaryCall,
  ServiceError,
  UntypedServiceImplementation,
  sendUnaryData,
} from "@grpc/grpc-js";
import { createModuleApplication } from "@effex/app";
import { ClientLifecycle, UseClient } from "@effex/client";
import { Module, createToken } from "@effex/core";
import { Middleware, OnStage } from "@effex/events";
import { Server, ServerCredentials, credentials, status } from "@grpc/grpc-js";
import { Deferred, Effect, Exit, Fiber } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { GrpcCallContext, GrpcClient } from "../src/index.js";
import { grpcClient, grpcService } from "../src/index.js";

interface HelloRequest {
  readonly name: string;
}
interface HelloReply {
  readonly greeting: string;
}
interface CountReply {
  readonly total: number;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value));
const decode = <A>(bytes: Uint8Array) => JSON.parse(Buffer.from(bytes).toString()) as A;

const Greeter = grpcService("greeter.v1.Greeter", {
  SayHello: { encode: (message: HelloRequest) => encode(message), decode: decode<HelloReply> },
  Count: {
    encode: (message: { readonly words: readonly string[] }) => encode(message),
    decode: decode<CountReply>,
  },
});
type GreeterClient = GrpcClient<typeof Greeter>;

/** A real gRPC server: replies with a greeting and the `authorization` metadata it received. */
function greeter() {
  const cancelled = Deferred.makeUnsafe<void>();
  const servers: Server[] = [];
  const implementation: UntypedServiceImplementation = {
    SayHello: (
      call: ServerUnaryCall<HelloRequest, HelloReply>,
      reply: sendUnaryData<HelloReply>,
    ) => {
      const { name } = call.request;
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
    Count: (
      call: ServerUnaryCall<{ words: string[] }, CountReply>,
      reply: sendUnaryData<CountReply>,
    ) => reply(null, { total: call.request.words.length }),
  };
  const definition = (path: string) => ({
    path: `/greeter.v1.Greeter/${path}`,
    requestStream: false as const,
    responseStream: false as const,
    requestSerialize: (value: unknown) => encode(value),
    requestDeserialize: (bytes: Buffer) => decode<never>(bytes),
    responseSerialize: (value: unknown) => encode(value),
    responseDeserialize: (bytes: Buffer) => decode<never>(bytes),
  });
  return Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ address: string; cancelled: Deferred.Deferred<void> }>((resolve, reject) => {
          const server = new Server();
          servers.push(server);
          server.addService(
            { SayHello: definition("SayHello"), Count: definition("Count") },
            implementation,
          );
          server.bindAsync("127.0.0.1:0", ServerCredentials.createInsecure(), (error, port) =>
            error ? reject(error) : resolve({ address: `127.0.0.1:${port}`, cancelled }),
          );
        }),
    ),
    () => Effect.sync(() => servers.forEach((server) => server.forceShutdown())),
  );
}

const Token = createToken<GreeterClient>("greeter");

function clientOf(address: string, middleware?: readonly MiddlewareEntry[]) {
  @Module()
  @UseClient({
    token: Token,
    client: grpcClient({ service: Greeter, address, credentials: credentials.createInsecure() }),
    ...(middleware ? { middleware } : {}),
  })
  class Root {}
  return Effect.map(createModuleApplication(Root), (application) => application.get(Token));
}

describe("gRPC client", () => {
  it("is typed by the service: each method takes its request and returns its reply", () => {
    expectTypeOf<GreeterClient["SayHello"]>().parameters.toMatchTypeOf<
      [HelloRequest, ...unknown[]]
    >();
    expectTypeOf<GreeterClient["SayHello"]>().returns.toEqualTypeOf<
      Effect.Effect<HelloReply, ServiceError>
    >();
    expectTypeOf<GreeterClient["Count"]>().returns.toEqualTypeOf<
      Effect.Effect<CountReply, ServiceError>
    >();
    expectTypeOf<keyof GreeterClient>().toEqualTypeOf<"SayHello" | "Count">();
    // Type-checked, never called.
    const misuse = (client: GreeterClient) => [
      // @ts-expect-error The request must match the method's request type.
      client.SayHello({ nam: "Ada" }),
      // @ts-expect-error A method the service does not declare.
      client.Missing({}),
    ];
    expect(misuse).toBeTypeOf("function");
    expect(() => grpcService("not a name", {})).toThrow(TypeError);
  });

  it("completes unary calls through UseClient and surfaces a server error with its status", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { address } = yield* greeter();
          const client = yield* clientOf(address);
          expect(yield* client.SayHello({ name: "Ada" })).toEqual({
            greeting: "Hello Ada (anonymous)",
          });
          expect(yield* client.Count({ words: ["a", "b", "c"] })).toEqual({ total: 3 });
          const failure = yield* Effect.flip(client.SayHello({ name: "fail" }));
          expect(failure.code).toBe(status.PERMISSION_DENIED);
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
        context.result = { greeting: (context.result as HelloReply).greeting.toUpperCase() };
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { address } = yield* greeter();
          const client = yield* clientOf(address, [Stages]);
          expect(yield* client.SayHello({ name: "Ada" })).toEqual({
            greeting: "HELLO GRACE (BEARER T)",
          });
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
          const client = yield* clientOf(address);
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
      ),
    );
  });
});
