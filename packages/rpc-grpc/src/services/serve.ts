import type { EventBus } from "@efkit/events";
import type {
  handleClientStreamingCall,
  handleUnaryCall,
  MethodDefinition,
  ServerCredentials,
} from "@grpc/grpc-js";
import type { Buffer } from "node:buffer";
import { Server } from "@grpc/grpc-js";
import { Effect } from "effect";
import type { GrpcPlan } from "../types/plan.js";
import { dispatchStream } from "../events/dispatch-stream.js";
import { dispatchRpc } from "../events/dispatch.js";
import { responseEncoder } from "../protobuf/encode-response.js";
import { streamCall } from "./stream-call.js";
import { unaryCall } from "./unary-call.js";

function bind(server: Server, address: string, credentials: ServerCredentials) {
  return Effect.callback<number, Error>((resume) => {
    server.bindAsync(address, credentials, (error, port) => {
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

export const serve = Effect.fnUntraced(function* (
  bus: EventBus,
  ready: Effect.Effect<void, unknown>,
  plan: GrpcPlan,
  { address, credentials }: { readonly address: string; readonly credentials: ServerCredentials },
  supplied?: Server,
) {
  const environment = yield* Effect.context();
  const server = yield* Effect.acquireRelease(
    Effect.sync(() => supplied ?? new Server()),
    (native) => Effect.orDie(shutdown(native)),
  );
  for (const [service, rpcs] of plan.services) {
    const definition = Object.create(null) as Record<string, MethodDefinition<Buffer, Buffer>>;
    const handlers = Object.create(null) as Record<
      string,
      handleUnaryCall<Buffer, Buffer> | handleClientStreamingCall<Buffer, Buffer>
    >;
    for (const rpc of rpcs) {
      const method = rpc.method.rpc;
      const encode = responseEncoder(rpc.output);
      definition[method] = {
        path: `/${service}/${method}`,
        requestStream: rpc.stream,
        responseStream: false,
        requestDeserialize: bytes,
        requestSerialize: bytes,
        responseDeserialize: bytes,
        responseSerialize: bytes,
      };
      const respond = (result: unknown) =>
        encode(result).pipe(
          Effect.catchCause((cause) =>
            bus.reportError(cause, { source: "grpc", module: rpc.owner, step: "grpc.encode" }),
          ),
        );
      if (rpc.stream) {
        handlers[method] = streamCall(environment, ready, rpc.method, (request, messages) =>
          Effect.flatMap(dispatchStream(bus, rpc)(request, messages), respond),
        );
      } else {
        handlers[method] = unaryCall(environment, ready, rpc.method, (request, requestBytes) =>
          Effect.flatMap(dispatchRpc(bus, rpc)(request, requestBytes), respond),
        );
      }
    }
    server.addService(definition, handlers);
  }
  const port = yield* Effect.uninterruptible(bind(server, address, credentials));
  yield* Effect.logInfo("gRPC server listening").pipe(Effect.annotateLogs({ address, port }));
  return Effect.never;
});
