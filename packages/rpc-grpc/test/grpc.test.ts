import type { GrpcEventContext, GrpcEventHandler, GrpcRequestContext } from "@effex/rpc-grpc";
import type { ClientUnaryCall, CallOptions, ServiceError } from "@grpc/grpc-js";
import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { EventModule, Middleware, OnStage } from "@effex/events";
import { RpcLifecycle, RpcModule, UseRpc } from "@effex/rpc";
import {
  GrpcMiddlewareId,
  Unary,
  UseGrpc,
  defineMessage,
  getProtoFiles,
  grpcServer,
} from "@effex/rpc-grpc";
import { Payload, Response } from "@effex/schema/grpc";
import { Client, Metadata, ServerCredentials, credentials, status } from "@grpc/grpc-js";
import { Deferred, Effect } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "protobufjs";
import { afterAll, describe, expect, it } from "vitest";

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
const Say = { service: "demo.v1.Greeter", rpc: "Say", doc: "Say hello." } as const;
const path = "/demo.v1.Greeter/Say";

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

const directory = mkdtempSync(join(tmpdir(), "effex-grpc-"));
const address = `unix:${join(directory, "server.sock")}`;
afterAll(() => rmSync(directory, { recursive: true, force: true }));
const server = grpcServer({ address, credentials: ServerCredentials.createInsecure() });

async function serveWithClient(
  root: Parameters<typeof getProtoFiles>[0],
  run: (client: Client) => Promise<void>,
) {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* createModuleApplication(root);
        const client = yield* Effect.acquireRelease(
          Effect.sync(() => new Client(address, credentials.createInsecure())),
          (native) => Effect.sync(() => native.close()),
        );
        yield* Effect.promise(() => run(client));
      }),
    ),
  );
}

describe("@effex/rpc-grpc", () => {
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
      inject: [Missing],
      useFactory: (value: string) => {
        acquisitions++;
        return value;
      },
    })
    @UseRpc({ adapter: server, handlers: [Handler] })
    class Root {}
    const files = getProtoFiles(Root);
    expect(files).toHaveLength(1);
    expect(RpcModule.getSchemas(Root)[0]).toMatchObject({ protocol: "grpc", protoFiles: files });
    expect(acquisitions).toBe(0);
  });

  it("does not open a listener for a group without handlers", async () => {
    @Module()
    @UseRpc({ adapter: server, handlers: [] })
    class Empty {}
    await Effect.runPromise(Effect.scoped(createModuleApplication(Empty)));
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
        expect(context.metadata.module).toBe(FirstModule);
        expect(context.payload.data.user_name).toBe("Ada");
        return { greeting: "first" };
      }
    }
    @Unary({ ...Say, rpc: "Second" })
    @Payload(Request)
    @Response(Reply)
    class Second {
      handle(context: GrpcEventContext<typeof Request>) {
        expect(context.metadata.module).toBe(SecondModule);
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
    const schema = parse(getProtoFiles(Root)[0]!.content).root.resolveAll();
    const method = schema.lookupService(Say.service).methods.Say!;
    const request = Buffer.from(method.resolvedRequestType!.encode({ userName: "Ada" }).finish());
    await serveWithClient(Root, async (client) => {
      const first = await invoke(client, request).result;
      const second = await invoke(client, request, new Metadata(), "/demo.v1.Greeter/Second")
        .result;
      expect(
        method.resolvedResponseType!.toObject(method.resolvedResponseType!.decode(first)),
      ).toEqual({
        greeting: "first",
      });
      expect(
        method.resolvedResponseType!.toObject(method.resolvedResponseType!.decode(second)),
      ).toEqual({
        greeting: "second",
      });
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

    @Module()
    @UseRpc({ adapter: server, handlers: [Greeter] })
    @UseModule(EventModule.configure(() => ({ middleware: [FeatureStages] })))
    class Feature {}

    @Module()
    @UseModule(Feature)
    @UseModule(
      EventModule.configure(() => ({ middleware: [{ middleware: RootStages, scope: "global" }] })),
    )
    class Root {}

    const files = getProtoFiles(Root);
    expect(files.map(({ name }) => name)).toEqual(["demo.v1.proto"]);
    expect(files[0]!.content).toContain("// Say hello.");
    const schema = parse(files[0]!.content).root;
    const method = schema.resolveAll().lookupService(Say.service).methods.Say!;
    const input = method.resolvedRequestType!;
    const output = method.resolvedResponseType!;
    const request = Buffer.from(input.encode({ userName: "Ada" }).finish());
    const metadata = new Metadata();
    metadata.add("prefix", "Hi");
    await serveWithClient(Root, async (client) => {
      const response = await invoke(client, request, metadata).result;
      expect(output.toObject(output.decode(response))).toEqual({ greeting: "Hi Ada (0)!" });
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
      ).rejects.toMatchObject({ code: status.INVALID_ARGUMENT });
      expect(stages).toEqual(["global guard", "guard"]);
      metadata.add("invalid-response", "yes");
      await expect(invoke(client, request, metadata).result).rejects.toMatchObject({
        code: status.INTERNAL,
        details: "gRPC request failed",
      });
    });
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
    @UseGrpc({ address, credentials: ServerCredentials.createInsecure(), handlers: [Greeter] })
    class Root {}
    expect(getProtoFiles(Root)).toHaveLength(1);
    await serveWithClient(Root, async (client) => {
      const reply = await invoke(client, Buffer.alloc(0)).result;
      expect(reply.toString()).toContain("short");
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
    expect(() => getProtoFiles(Incomplete)).toThrow("@Unary, @Payload and @Response");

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
    expect(() => getProtoFiles(Duplicate)).toThrow(`Multiple gRPC handlers for ${path}`);
  });

  it("rejects streaming declarations and duplicate field numbers", () => {
    // @ts-expect-error Streaming is not part of the public decorator API.
    expect(() => Unary({ ...Say, unary: false })).toThrow("Invalid unary gRPC method");
    expect(() =>
      defineMessage({
        name: "DuplicateFields",
        fields: { first: { number: 1, type: "string" }, second: { number: 1, type: "bool" } },
      }),
    ).toThrow("duplicate protobuf field number 1");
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
