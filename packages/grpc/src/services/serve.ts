import { Server } from "@grpc/grpc-js";
import { Effect } from "effect";
import { ApplicationReadiness } from "@effex/core/extension";
import { dispatchRpc } from "../events/dispatch.js";
import { encodeResponse } from "../protobuf/encode-response.js";
import { GrpcServer } from "./grpc-server.js";
import { unaryCall } from "./unary-call.js";
import type { Buffer } from "node:buffer";
import type { handleUnaryCall, MethodDefinition, ServerCredentials } from "@grpc/grpc-js";
import type { EventBus } from "@effex/events";
import type { GrpcPlan } from "../types/plan.js";

function bind(server: Server, address: string, credentials: ServerCredentials) {
  return Effect.callback<number, Error>((resume) => {
    server.bindAsync(address, credentials, (error, port) => {
      if (error) {
        server.forceShutdown();
      }
      resume(error ? Effect.fail(error) : Effect.succeed(port));
    });
  });
}

function shutdown(server: Server) {
  return Effect.callback<void, Error>((resume) => {
    server.tryShutdown((error) => resume(error ? Effect.fail(error) : Effect.void));
  });
}

const bytes = (value: Buffer): Buffer => value;

export const serve = Effect.fnUntraced(function* (bus: EventBus, plan: GrpcPlan) {
  const environment = yield* Effect.context();
  const { address, credentials } = yield* GrpcServer;
  const readiness = yield* ApplicationReadiness;
  const server = yield* Effect.acquireRelease(
    Effect.sync(() => new Server()),
    (native) => Effect.orDie(shutdown(native)),
  );
  for (const [service, rpcs] of plan.services) {
    const definition = Object.create(null) as Record<string, MethodDefinition<Buffer, Buffer>>;
    const handlers = Object.create(null) as Record<string, handleUnaryCall<Buffer, Buffer>>;
    for (const rpc of rpcs) {
      const method = rpc.method.rpc;
      const dispatch = dispatchRpc(bus, rpc);
      definition[method] = {
        path: `/${service}/${method}`,
        requestStream: false,
        responseStream: false,
        requestDeserialize: bytes,
        requestSerialize: bytes,
        responseDeserialize: bytes,
        responseSerialize: bytes,
      };
      handlers[method] = unaryCall(
        environment,
        readiness.ready,
        rpc.method,
        (request, requestBytes) =>
          Effect.flatMap(dispatch(request, requestBytes), (result) =>
            encodeResponse(rpc.output, result).pipe(
              Effect.catchCause((cause) =>
                bus.reportError(cause, { source: "grpc", module: rpc.owner, step: "grpc.encode" }),
              ),
            ),
          ),
      );
    }
    server.addService(definition, handlers);
  }
  const port = yield* Effect.uninterruptible(bind(server, address, credentials));
  yield* Effect.logInfo("gRPC server listening").pipe(Effect.annotateLogs({ address, port }));
  return Effect.never;
});
