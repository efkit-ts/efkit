import type { EventErrorContext } from "@efkit/events";
import type { AppMiddlewareEntry } from "@efkit/events";
import type {
  GrpcEventContext,
  GrpcEventHandler,
  GrpcMessageData,
  GrpcRequestContext,
} from "@efkit/rpc-grpc";
import type { ClientUnaryCall, CallOptions, ServiceError } from "@grpc/grpc-js";
import { Module, serviceKey, UseLayer, UseModule, createToken } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { EventModule, Middleware, On, OnError, OnStage } from "@efkit/events";
import { RpcLifecycle, UseRpc, rpcDeclarations } from "@efkit/rpc";
import {
  GrpcMiddlewareId,
  GrpcPayloadMiddleware,
  Stream,
  Unary,
  UseGrpc,
  compilePlan,
  defineMessage,
  grpcServer,
} from "@efkit/rpc-grpc";
import { Operation } from "@efkit/schema";
import { Payload, Response } from "@efkit/schema/grpc";
import { Client, Metadata, ServerCredentials, credentials, status } from "@grpc/grpc-js";
import { Deferred, Effect } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { protoFilesFromGraph } from "./proto-files.js";
import { protoMethod } from "./proto-method.test-helper.js";
import { runApplication } from "./run-application.test-helper.js";

const Request = defineMessage({
  name: "SayRequest",
  fields: {
    user_name: { number: 1, type: "string" },
    scores: { number: 2, type: "uint32", repeated: true },
  },
});
const Reply = defineMessage({
  name: "SayReply",
  fields: { greeting: { number: 1, type: "string" } },
});
const Say = { service: "demo.v1.Greeter", rpc: "Say" } as const;
const path = "/demo.v1.Greeter/Say";
const echoPath = "/demo.v1.Greeter/Echo";
const Echo = defineMessage({
  name: "Echo",
  doc: "An echo.",
  fields: {
    user_name: { number: 1, type: "string" },
    blob: { number: 2, type: "bytes" },
    scores: { number: 3, type: "uint32", repeated: true },
    enabled: { number: 4, type: "bool" },
    count: { number: 5, type: "int32" },
    ratio: { number: 6, type: "double" },
  },
});
const Summary = defineMessage({
  name: "Summary",
  fields: { total: { number: 1, type: "uint32" } },
});
const echoData = (user_name = ""): GrpcMessageData<typeof Echo> => ({
  user_name,
  blob: new Uint8Array(),
  scores: [],
  enabled: false,
  count: 0,
  ratio: 0,
});
const echoProto = `syntax = "proto3";
package demo.v1;

// An echo.
message Echo {
  string user_name = 1;
  bytes blob = 2;
  repeated uint32 scores = 3;
  bool enabled = 4;
  int32 count = 5;
  double ratio = 6;
}

message Summary {
  uint32 total = 1;
}

service Admin {
  rpc Inspect(.demo.v1.Echo) returns (.demo.v1.Summary);
}

service Greeter {
  // Echo the input.
  rpc Echo(.demo.v1.Echo) returns (.demo.v1.Echo);
}
`;

// Wire helpers keep the assertions independent of the test client's codec.
const varint = (value: number | bigint): number[] => {
  let rest = BigInt.asUintN(64, BigInt(value));
  const out: number[] = [];
  for (; rest > 0x7fn; rest >>= 7n) {
    out.push(Number(rest & 0x7fn) | 0x80);
  }
  return [...out, Number(rest)];
};
const lengthDelimited = (field: number, ...payload: number[]): number[] => [
  (field << 3) | 2,
  ...varint(payload.length),
  ...payload,
];
// A canonical `Echo` on the wire: every field set, in field-number order, packed repeated.
const echoWire = (user_name: string): Buffer =>
  Buffer.from([
    ...lengthDelimited(1, ...Buffer.from(user_name)),
    ...lengthDelimited(2, 1, 2, 3),
    ...lengthDelimited(3, ...varint(1), ...varint(2), ...varint(300)),
    4 << 3,
    1,
    5 << 3,
    ...varint(-1),
    (6 << 3) | 1,
    ...Buffer.from(new Float64Array([1.5]).buffer),
  ]);

function invoke(
  client: Client,
  payload: Buffer,
  metadata = new Metadata(),
  rpcPath = path,
): { result: Promise<Buffer>; cancel: () => void } {
  let call: ClientUnaryCall;
  const result = new Promise<Buffer>((resolve, reject) => {
    const options: CallOptions = { deadline: Date.now() + 3000 };
    call = client.makeUnaryRequest(
      rpcPath,
      (bytes: Buffer) => bytes,
      (bytes) => bytes,
      payload,
      metadata,
      options,
      (error: ServiceError | null, reply?: Buffer) => (error ? reject(error) : resolve(reply!)),
    );
  });
  return { result, cancel: () => call.cancel() };
}

const directory = mkdtempSync(join(tmpdir(), "efkit-grpc-"));
const address = `unix:${join(directory, "server.sock")}`;
afterAll(() => rmSync(directory, { recursive: true, force: true }));
const server = grpcServer({ address, credentials: ServerCredentials.createInsecure() });

async function serveWithClient(
  root: Parameters<typeof protoFilesFromGraph>[0],
  run: (client: Client) => Promise<void>,
  middleware: readonly AppMiddlewareEntry[] = [],
) {
  await Effect.runPromise(
    runApplication(
      root,
      Effect.gen(function* () {
        const client = yield* Effect.acquireRelease(
          Effect.sync(() => new Client(address, credentials.createInsecure())),
          (native) => Effect.sync(() => native.close()),
        );
        yield* Effect.promise(() => run(client));
      }),
      { events: { middleware } },
    ),
  );
}

function planOf(root: Parameters<typeof protoFilesFromGraph>[0]) {
  const graph = inspectModuleGraph(root, metadata.fork());
  const registrations = graph.modules.flatMap((owner) =>
    (graph.metadata.get(rpcDeclarations, owner) ?? [])
      .filter(({ adapter }) => adapter === server.token)
      .map(({ handlers }) => ({ owner, handlers })),
  );
  return [compilePlan(registrations, graph.metadata)];
}

describe("@efkit/rpc-grpc", () => {
  it("inspects protobuf and RPC schemas without planning unrelated late providers", () => {
    const Missing = createToken<string>("unavailable-late-input");
    const Unrelated = createToken<string>("unrelated-late-provider");
    let acquisitions = 0;
    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class Handler {
      handle() {
        return { greeting: "unused" };
      }
    }
    @Module()
    @UseLayer({
      token: Unrelated,
      *use() {
        const value: string = yield* serviceKey(Missing);
        acquisitions++;
        return value;
      },
    })
    @UseRpc({ adapter: server, handlers: [Handler] })
    class Root {}
    const files = protoFilesFromGraph(Root);
    expect(files).toHaveLength(1);
    expect(acquisitions).toBe(0);
  });

  it("does not open a listener for a group without handlers", async () => {
    @Module()
    @UseRpc({ adapter: server, handlers: [] })
    class Empty {}
    await Effect.runPromise(runApplication(Empty, Effect.void));
    const [plan] = planOf(Empty);
    expect(plan!.services.size).toBe(0);
  });

  it("keeps modules that select one adapter on one listener while preserving handler owners", async () => {
    const stages: string[] = [];
    @Middleware()
    class CustomStages {
      @OnStage(RpcLifecycle, "guard")
      auth(context: GrpcRequestContext) {
        expect(context.payload).toBeUndefined();
        stages.push("auth");
      }

      @OnStage(RpcLifecycle, "result")
      result(context: GrpcRequestContext) {
        expect(context.result).toEqual({ greeting: "first" });
        stages.push("result");
      }
    }
    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class First {
      handle(context: GrpcEventContext<typeof Request>) {
        expect(context.module).toBe(FirstModule);
        expect(context.payload.data.user_name).toBe("Ada");
        return { greeting: "first" };
      }
    }
    @Unary({ ...Say, rpc: "Second" })
    @Payload(Request)
    @Response(Reply)
    class Second {
      handle(context: GrpcEventContext<typeof Request>) {
        expect(context.module).toBe(SecondModule);
        expect(context.payload.data.user_name).toBe("Ada");
        return { greeting: "second" };
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [] })
    class Listener {}
    @Module()
    @UseModule(Listener)
    @UseRpc({ adapter: server.token, handlers: [First], middleware: [CustomStages] })
    class FirstModule {}
    @Module()
    @UseModule(Listener)
    @UseRpc({ adapter: server.token, handlers: [Second] })
    class SecondModule {}
    @Module()
    @UseModule(FirstModule)
    @UseModule(SecondModule)
    class Root {}
    const method = protoMethod(protoFilesFromGraph(Root), Say.service, Say.rpc);
    const request = method.requestSerialize({ user_name: "Ada" });
    await serveWithClient(Root, async (client) => {
      const first = await invoke(client, request).result;
      const second = await invoke(client, request, new Metadata(), "/demo.v1.Greeter/Second")
        .result;
      expect(method.responseDeserialize(first)).toEqual({ greeting: "first" });
      expect(method.responseDeserialize(second)).toEqual({ greeting: "second" });
      expect(stages).toEqual(["auth", "result"]);
    });
  });

  it("runs one lifecycle for the selected method and guards before decoding", async () => {
    const stages: string[] = [];
    @Middleware()
    class RootStages {
      @OnStage(RpcLifecycle, "guard")
      guard(context: GrpcRequestContext) {
        expect(context.request.metadata.get("prefix")).toEqual(["Hi"]);
        stages.push("global guard");
      }

      @OnStage(RpcLifecycle, "result")
      result(context: GrpcRequestContext) {
        stages.push("global result");
        if (context.request.metadata.get("invalid-response").length) {
          context.result = {};
        }
      }
    }

    @Middleware()
    class FeatureStages {
      @OnStage(RpcLifecycle, "guard")
      guard(context: GrpcRequestContext) {
        expect(context.payload).toBeUndefined();
        stages.push("guard");
      }

      @OnStage(RpcLifecycle, "result")
      result(context: GrpcEventContext<typeof Request>) {
        stages.push("result");
        context.result = { greeting: `${(context.result as { greeting: string }).greeting}!` };
      }
    }

    @Unary(Say)
    @Operation({ summary: "Say hello.", description: "Names the caller." })
    @Payload(Request)
    @Response(Reply)
    class Greeter implements GrpcEventHandler<typeof Request, typeof Reply> {
      handle(context: GrpcEventContext<typeof Request>) {
        stages.push("handle");
        expect(context.parent).toBeUndefined();
        const { metadata, data } = context.payload;
        const reply = {
          greeting: `${String(metadata.get("prefix")[0])} ${data.user_name} (${data.scores.length})`,
        };
        return Effect.acquireRelease(Effect.succeed(reply), () =>
          Effect.sync(() => {
            stages.push("cleanup");
          }),
        );
      }
    }
    expect(EventModule.getMiddleware(Greeter)).toContainEqual(
      expect.objectContaining({ id: GrpcMiddlewareId.payload }),
    );

    const reported: [string, unknown][] = [];
    @OnError(Error)
    class Reports {
      handle(context: EventErrorContext) {
        reported.push([context.step, context.input]);
      }
    }

    @Module()
    @UseRpc({ adapter: server, handlers: [Greeter] })
    @UseModule(EventModule.configure({ middleware: [FeatureStages], errorHandlers: [Reports] }))
    class Feature {}

    @Module()
    @UseModule(Feature)
    class Root {}

    const files = protoFilesFromGraph(Root);
    expect(files.map(({ name }) => name)).toEqual(["demo.v1.proto"]);
    expect(files[0]!.content).toContain("// Say hello.\n  //\n  // Names the caller.");
    const method = protoMethod(files, Say.service, Say.rpc);
    const request = method.requestSerialize({ user_name: "Ada" });
    const metadata = new Metadata();
    metadata.add("prefix", "Hi");
    await serveWithClient(
      Root,
      async (client) => {
        const response = await invoke(client, request, metadata).result;
        expect(method.responseDeserialize(response)).toEqual({ greeting: "Hi Ada (0)!" });
        expect(stages).toEqual([
          "global guard",
          "guard",
          "handle",
          "result",
          "global result",
          "cleanup",
        ]);
        stages.length = 0;
        await expect(
          invoke(client, request, metadata, "/demo.v1.Greeter/Missing").result,
        ).rejects.toMatchObject({ code: status.UNIMPLEMENTED });
        expect(stages).toEqual([]);
        await expect(
          invoke(client, Buffer.from([0x0a, 0x05]), metadata).result,
        ).rejects.toMatchObject({
          code: status.INVALID_ARGUMENT,
          details: "Invalid protobuf request",
        });
        expect(stages).toEqual(["global guard", "guard"]);
        metadata.add("invalid-response", "yes");
        await expect(invoke(client, request, metadata).result).rejects.toMatchObject({
          code: status.INTERNAL,
          details: "gRPC request failed",
        });
        const [payloadStep, payload] = reported[0]!;
        const [encodeStep, encoded] = reported[1]!;
        expect([payloadStep, encodeStep]).toEqual(["grpc.request", "grpc.encode"]);
        expect(payload).toMatchObject({ _tag: "InvalidGrpcPayload", cause: expect.any(Error) });
        expect(encoded).toMatchObject({
          _tag: "InvalidGrpcResponse",
          cause: expect.any(TypeError),
        });
        expect(encoded).toHaveProperty(
          "cause.message",
          "Invalid protobuf response field SayReply.greeting",
        );
      },
      [RootStages],
    );
  });

  it("keeps the decoder's own failure as the cause of a rejected payload", async () => {
    const failure = new TypeError("undecodable");
    const context = {
      bytes: new Uint8Array(),
      decode: () => {
        throw failure;
      },
      request: { metadata: new Metadata() },
    } as unknown as Parameters<GrpcPayloadMiddleware["validate"]>[0];
    const rejected = await Effect.runPromise(
      Effect.flip(new GrpcPayloadMiddleware().validate(context)),
    );
    expect(rejected).toMatchObject({ _tag: "InvalidGrpcPayload" });
    expect((rejected as { cause: unknown }).cause).toBe(failure);
  });

  it("UseGrpc is UseRpc with the server options inline", async () => {
    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class Greeter {
      handle() {
        return { greeting: "short" };
      }
    }
    @Module()
    @UseGrpc({ handlers: [Greeter] }, { address, credentials: ServerCredentials.createInsecure() })
    class Root {}
    expect(protoFilesFromGraph(Root)).toHaveLength(1);
    await serveWithClient(Root, async (client) => {
      const reply = await invoke(client, Buffer.alloc(0)).result;
      expect(reply.toString()).toContain("short");
    });
  });

  it("UseGrpc resolves its server options from a generator", async () => {
    const Address = createToken<string>("grpc-address");
    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class Greeter {
      handle() {
        return { greeting: "generated" };
      }
    }
    @Module()
    @UseGrpc({ handlers: [Greeter] }, function* () {
      return {
        address: yield* serviceKey(Address),
        credentials: ServerCredentials.createInsecure(),
      };
    })
    @UseLayer(Address, address)
    class Root {}
    await serveWithClient(Root, async (client) => {
      const reply = await invoke(client, Buffer.alloc(0)).result;
      expect(reply.toString()).toContain("generated");
    });
  });

  it("interrupts a cancelled RPC and releases its method scope", async () => {
    const entered = Deferred.makeUnsafe<void>();
    const released = Deferred.makeUnsafe<void>();
    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class Greeter {
      handle() {
        return Effect.acquireRelease(Deferred.succeed(entered, undefined), () =>
          Deferred.succeed(released, undefined),
        ).pipe(Effect.andThen(Effect.never));
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [Greeter] })
    class Root {}
    await serveWithClient(Root, async (client) => {
      const { result, cancel } = invoke(client, Buffer.alloc(0));
      const cancelled = expect(result).rejects.toMatchObject({ code: status.CANCELLED });
      await Effect.runPromise(Deferred.await(entered).pipe(Effect.timeout("2 seconds")));
      cancel();
      await cancelled;
      await Effect.runPromise(Deferred.await(released).pipe(Effect.timeout("2 seconds")));
    });
  });

  it("rejects missing declarations and duplicate RPCs before binding", () => {
    @Unary(Say)
    @Payload(Request)
    class MissingResponse {
      handle() {}
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [MissingResponse] })
    class Incomplete {}
    expect(() => protoFilesFromGraph(Incomplete)).toThrow(
      "@Unary or @Stream, @Payload and @Response",
    );

    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class First {
      handle() {
        return { greeting: "first" };
      }
    }
    @Unary(Say)
    @Payload(Request)
    @Response(Reply)
    class Second {
      handle() {
        return { greeting: "second" };
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [First, Second] })
    class Duplicate {}
    expect(() => protoFilesFromGraph(Duplicate)).toThrow(`Multiple gRPC handlers for ${path}`);
  });

  it("rejects mismatched method kinds and duplicate field numbers", () => {
    expect(() => Unary({ ...Say, stream: true })).toThrow("Invalid unary gRPC method");
    expect(() => Stream({ ...Say, stream: false })).toThrow("Invalid client-streaming gRPC method");
    // @ts-expect-error An RPC is documented with @Operation, not a method property.
    expect(Unary({ ...Say, doc: "Removed." })).toBeTypeOf("function");
    expect(() =>
      defineMessage({
        name: "DuplicateFields",
        fields: { first: { number: 1, type: "string" }, second: { number: 1, type: "bool" } },
      }),
    ).toThrow("duplicate protobuf field number 1");
  });

  it("emits checked-in proto3 text for shared declarations and rejects conflicting ones", () => {
    const Copy = defineMessage({
      name: "Echo",
      doc: "An echo.",
      fields: {
        user_name: { number: 1, type: "string" },
        blob: { number: 2, type: "bytes" },
        scores: { number: 3, type: "uint32", repeated: true },
        enabled: { number: 4, type: "bool" },
        count: { number: 5, type: "int32" },
        ratio: { number: 6, type: "double" },
      },
    });
    @Unary({ service: "demo.v1.Greeter", rpc: "Echo" })
    @Operation({ summary: "Echo the input." })
    @Payload(Echo)
    @Response(Echo)
    class EchoHandler {
      handle() {
        return echoData();
      }
    }
    @Unary({ service: "demo.v1.Admin", rpc: "Inspect" })
    @Payload(Copy)
    @Response(Summary)
    class Inspect {
      handle() {
        return { total: 0 };
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [EchoHandler] })
    class GreeterModule {}
    @Module()
    @UseRpc({ adapter: server.token, handlers: [Inspect] })
    class AdminModule {}
    @Module()
    @UseModule(GreeterModule)
    @UseModule(AdminModule)
    class Root {}
    expect(protoFilesFromGraph(Root)).toEqual([{ name: "demo.v1.proto", content: echoProto }]);

    const Conflicting = defineMessage({
      name: "Echo",
      fields: { user_name: { number: 1, type: "bytes" } },
    });
    @Unary({ service: "demo.v1.Admin", rpc: "Reset" })
    @Payload(Conflicting)
    @Response(Summary)
    class Reset {
      handle() {
        return { total: 0 };
      }
    }
    @Module()
    @UseRpc({ adapter: server.token, handlers: [Reset] })
    class ResetModule {}
    @Module()
    @UseModule(Root)
    @UseModule(ResetModule)
    class ConflictingRoot {}
    expect(() => protoFilesFromGraph(ConflictingRoot)).toThrow(
      "Conflicting protobuf definitions for demo.v1.Echo",
    );
  });

  it("resolves each output to an Effect message descriptor, or names what does not resolve", () => {
    @Unary({ service: "demo.v1.Greeter", rpc: "Echo" })
    @Payload(Echo)
    @Response(Echo)
    class EchoHandler {
      handle() {
        return echoData();
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [EchoHandler] })
    class Root {}
    const [plan] = planOf(Root);
    const [echo] = plan!.services.get("demo.v1.Greeter")!;
    expect(echo!.output).toMatchObject({
      _tag: "MessageDescriptor",
      typeName: "demo.v1.Echo",
      file: { name: "demo.v1.proto", edition: "proto3" },
    });
    expect(
      echo!.output.fields.map((field) => [
        field.name,
        field.number,
        field.kind,
        field.type.kind === "scalar" ? field.type.scalar : field.type.kind,
      ]),
    ).toEqual([
      ["user_name", 1, "singular", "string"],
      ["blob", 2, "singular", "bytes"],
      ["scores", 3, "list", "uint32"],
      ["enabled", 4, "singular", "bool"],
      ["count", 5, "singular", "int32"],
      ["ratio", 6, "singular", "double"],
    ]);

    // A message cannot share its service's fully qualified name.
    @Unary({ service: "demo.v1.Greeter", rpc: "Clash" })
    @Payload(defineMessage({ name: "Greeter", fields: { name: { number: 1, type: "string" } } }))
    @Response(Summary)
    class Clash {
      handle() {
        return { total: 0 };
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [Clash] })
    class Clashing {}
    expect(() => planOf(Clashing)).toThrow(/Invalid gRPC protobuf descriptors:.*demo\.v1\.Greeter/);

    // Bypassing @Unary does not bypass the protobuf naming rules.
    @On("demo.v1:Greeter-Echo.Echo")
    @Payload(Echo)
    @Response(Echo)
    class Renamed {
      handle() {
        return echoData();
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [Renamed] })
    class RenamedRoot {}
    expect(() => planOf(RenamedRoot)).toThrow("Invalid gRPC method demo.v1:Greeter-Echo.Echo");
  });

  it("decodes defaults, exact names, bytes and repeated scalars, and rejects invalid responses", async () => {
    const seen: unknown[] = [];
    const stages: string[] = [];
    const reported: [string, unknown][] = [];
    // Each entry replaces a valid reply when `user_name` is its key.
    const invalid: Record<string, (data: Record<string, unknown>) => unknown> = {
      omitted: ({ user_name }) => ({ user_name }),
      "wrong-type": (data) => ({ ...data, user_name: 42 }),
      "not-array": (data) => ({ ...data, scores: 5 }),
      sparse: (data) => {
        // [1, <hole>, 3]
        const scores = [1];
        scores[2] = 3;
        return { ...data, scores };
      },
      range: (data) => ({ ...data, count: 2_147_483_648 }),
      null: (data) => ({ ...data, user_name: null }),
      "not-object": () => 42,
    };
    const names = Object.keys(invalid);
    @Middleware()
    class Guard {
      @OnStage(RpcLifecycle, "guard")
      guard(context: GrpcRequestContext) {
        expect(context.payload).toBeUndefined();
        stages.push("guard");
      }
    }
    @OnError(Error)
    class Reports {
      handle(context: EventErrorContext) {
        reported.push([context.step, context.input]);
      }
    }
    @Unary({ service: "demo.v1.Greeter", rpc: "Echo" })
    @Payload(Echo)
    @Response(Echo)
    class EchoHandler {
      handle(context: GrpcEventContext<typeof Echo>) {
        const { data } = context.payload;
        seen.push(data);
        const corrupt = invalid[data.user_name];
        return (corrupt ? corrupt(data as Record<string, unknown>) : data) as GrpcMessageData<
          typeof Echo
        >;
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [EchoHandler] })
    @UseModule(EventModule.configure({ middleware: [Guard], errorHandlers: [Reports] }))
    class Root {}
    await serveWithClient(Root, async (client) => {
      const call = (payload: Buffer) => invoke(client, payload, new Metadata(), echoPath).result;
      expect(await call(echoWire("Ada"))).toEqual(echoWire("Ada"));
      expect(await call(Buffer.alloc(0))).toEqual(Buffer.alloc(0));
      expect(seen).toEqual([
        {
          user_name: "Ada",
          blob: Uint8Array.from([1, 2, 3]),
          scores: [1, 2, 300],
          enabled: true,
          count: -1,
          ratio: 1.5,
        },
        { user_name: "", blob: new Uint8Array(), scores: [], enabled: false, count: 0, ratio: 0 },
      ]);
      expect(Object.keys(seen[0] as object)).toEqual([
        "user_name",
        "blob",
        "scores",
        "enabled",
        "count",
        "ratio",
      ]);
      for (const bytes of [
        Buffer.from([0x0a, 0x02, 0xff, 0xfe]),
        Buffer.from([0x0a, 0x05, 0x41]),
        Buffer.from([0x00]),
      ]) {
        await expect(call(bytes)).rejects.toMatchObject({
          code: status.INVALID_ARGUMENT,
          details: "Invalid protobuf request",
        });
      }
      expect(stages).toHaveLength(5);
      expect(seen).toHaveLength(2);
      for (const name of names) {
        const failure = (await call(echoWire(name)).catch(
          (error: ServiceError) => error,
        )) as ServiceError;
        expect(failure).toMatchObject({ code: status.INTERNAL, details: "gRPC request failed" });
        expect(failure.message).not.toMatch(/Expected|Echo\./);
      }
      expect(seen).toHaveLength(2 + names.length);
      expect(stages).toHaveLength(5 + names.length);
      expect(reported.map(([step, error]) => [step, (error as { _tag: string })._tag])).toEqual([
        ...Array.from({ length: 3 }, () => ["grpc.request", "InvalidGrpcPayload"]),
        ...Array.from({ length: names.length }, () => ["grpc.encode", "InvalidGrpcResponse"]),
      ]);
    });
  });
});

// Checked by the same TypeScript diagnostics used in the editor.
function invalidDecorators() {
  // @ts-expect-error The handler must be able to consume Request, not Reply.
  @Payload(Request)
  class WrongInput {
    handle(context: GrpcEventContext<typeof Reply>) {
      return context.payload.data;
    }
  }
  // @ts-expect-error Reply declares greeting as a string.
  @Response(Reply)
  class WrongOutput {
    handle() {
      return { greeting: 42 };
    }
  }
  return [WrongInput, WrongOutput];
}
void invalidDecorators;
