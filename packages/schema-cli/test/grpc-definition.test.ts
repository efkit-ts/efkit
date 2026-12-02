import type { GrpcEventContext } from "@effex/rpc-grpc";
import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, createToken } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { Middleware, OnStage } from "@effex/events";
import { RpcLifecycle, UseRpc } from "@effex/rpc";
import { Unary, defineMessage, grpcServer } from "@effex/rpc-grpc";
import { schemaMetadata } from "@effex/schema";
import { Payload, Response } from "@effex/schema/grpc";
import { Client, Server, ServerCredentials, credentials } from "@grpc/grpc-js";
import { Effect } from "effect";
import { parse } from "protobufjs";
import { describe, expect, it, vi } from "vitest";
import { protoFilesFromGraph } from "./proto-files.js";

describe("role-specific gRPC definition", () => {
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
      const audited: unknown[] = [];
      @Middleware()
      class Audit {
        @OnStage(RpcLifecycle, "result")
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
      expect(metadata.get(schemaMetadata.payload, Hello)).toEqual(Input);
      expect(metadata.get(schemaMetadata.responses, Hello)).toEqual([{ model: Output }]);
      @Module()
      @UseLayer(connection, native)
      @UseRpc({
        adapter: grpcServer({
          connection: token ? connection : native,
          address: "127.0.0.1:0",
          credentials: ServerCredentials.createInsecure(),
        }),
        handlers: [Hello],
        middleware: [Audit],
      })
      class Root {}
      const proto = protoFilesFromGraph(Root);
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
