import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { EventModule, Middleware, OnStage } from "@effex/events";
import { UseRpc, RpcModule } from "@effex/rpc";
import { Payload, Response } from "@effex/schema/grpc";
import { Client, Server, ServerCredentials, credentials } from "@grpc/grpc-js";
import { Effect } from "effect";
import { parse } from "protobufjs";
import { describe, expect, it, vi } from "vitest";
import type { GrpcEventContext } from "../src/index.js";
import { GrpcModule, Unary, UseGrpc, defineMessage, grpcServer } from "../src/index.js";

describe("role-specific gRPC definition", () => {
  it("rejects lifecycles that remove required payload validation", () => {
    class Handler {
      handle() {}
    }
    const lifecycle = { before: ["guard"], after: [] };
    expect(() => UseGrpc({ handlers: [Handler], lifecycle })).toThrow(
      "gRPC lifecycle must include validate before the handler",
    );
    expect(() =>
      UseRpc({
        namespace: "invalid",
        server: grpcServer(),
        handlers: [Handler],
        lifecycle,
      }),
    ).toThrow("gRPC lifecycle must include validate before the handler");
  });

  it.each([false, true])(
    "serves through an explicitly supplied server (token: %s), without acquiring during schema generation",
    async (token) => {
      const native = new Server();
      const connection = createToken<Server>("native-grpc");
      let port = 0;
      const bind = native.bindAsync.bind(native);
      const bindSpy = vi
        .spyOn(native, "bindAsync")
        .mockImplementation((address, security, callback) =>
          bind(address, security, (error, bound) => {
            port = bound;
            callback(error, bound);
          }),
        );
      const shutdown = vi.spyOn(native, "tryShutdown");
      const Input = defineMessage({
        name: "Input",
        fields: { name: { type: "string", number: 1 } },
      });
      const Output = defineMessage({
        name: "Output",
        fields: { greeting: { type: "string", number: 1 } },
      });
      const lifecycle = { before: ["guard", "validate"], after: ["audit"] } as const;
      const audited: unknown[] = [];
      @Middleware()
      class Audit {
        @OnStage(lifecycle, "audit")
        audit(context: GrpcEventContext<typeof Input>) {
          audited.push(context.result);
        }
      }
      @Unary({ service: "example.Greeter", rpc: "Hello" })
      @Payload(Input)
      @Response(Output)
      class Hello {
        async handle(context: GrpcEventContext<typeof Input>) {
          return { greeting: `Hello ${context.payload.data.name}` };
        }
      }
      @Module()
      @UseLayer(connection, native)
      @UseRpc({
        namespace: "hello",
        server: grpcServer({
          connection: token ? connection : native,
          address: "127.0.0.1:0",
          credentials: ServerCredentials.createInsecure(),
        }),
        handlers: [Hello],
        lifecycle,
      })
      @UseModule(EventModule.configure(() => ({ middleware: [Audit] })))
      class Root {}
      const proto = GrpcModule.getProtoFiles(Root);
      expect(RpcModule.getSchemas(Root)[0]).toMatchObject({ protocol: "grpc", protoFiles: proto });
      expect(bindSpy).not.toHaveBeenCalled();
      const schema = parse(proto[0]!.content).root.resolveAll();
      const method = schema.lookupService("example.Greeter").methods.Hello!;
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            yield* createModuleApplication(Root);
            const client = yield* Effect.acquireRelease(
              Effect.sync(() => new Client(`127.0.0.1:${port}`, credentials.createInsecure())),
              (value) => Effect.sync(() => value.close()),
            );
            const reply = yield* Effect.promise(
              () =>
                new Promise<Buffer>((resolve, reject) => {
                  client.makeUnaryRequest(
                    "/example.Greeter/Hello",
                    (bytes: Buffer) => bytes,
                    (bytes) => bytes,
                    Buffer.from(method.resolvedRequestType!.encode({ name: "Ada" }).finish()),
                    { deadline: Date.now() + 2000 },
                    (error, response?: Buffer) => {
                      if (error) {
                        reject(error);
                      } else {
                        resolve(response!);
                      }
                    },
                  );
                }),
            );
            expect(
              method.resolvedResponseType!.toObject(method.resolvedResponseType!.decode(reply)),
            ).toEqual({ greeting: "Hello Ada" });
          }),
        ),
      );
      expect(shutdown).toHaveBeenCalledOnce();
      expect(audited).toEqual([{ greeting: "Hello Ada" }]);
    },
  );
});
