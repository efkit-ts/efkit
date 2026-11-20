import { status } from "@grpc/grpc-js";
import { Cause, Effect, Exit } from "effect";
import { InvalidGrpcPayload } from "../errors/invalid-payload.js";
import type { Buffer } from "node:buffer";
import type { handleUnaryCall } from "@grpc/grpc-js";
import type { Context } from "effect";
import type { GrpcMethod, GrpcRequest } from "../types/grpc.js";

export function unaryCall(
  environment: Context.Context<never>,
  ready: Effect.Effect<void, unknown>,
  method: GrpcMethod,
  execute: (request: GrpcRequest, bytes: Buffer) => Effect.Effect<Buffer, unknown>,
): handleUnaryCall<Buffer, Buffer> {
  const run = Effect.runCallbackWith(environment);
  return (call, callback) => {
    if (call.cancelled) {
      return;
    }
    const abort = new AbortController();
    const cancel = () => abort.abort();
    call.once("cancelled", cancel);
    run(
      Effect.andThen(
        ready,
        Effect.suspend(() => execute({ method, metadata: call.metadata }, call.request)),
      ),
      {
        signal: abort.signal,
        onExit: (exit) => {
          call.removeListener("cancelled", cancel);
          if (!call.cancelled) {
            if (Exit.isSuccess(exit)) {
              callback(null, exit.value);
            } else {
              const invalid = Cause.squash(exit.cause) instanceof InvalidGrpcPayload;
              callback({
                code: invalid ? status.INVALID_ARGUMENT : status.INTERNAL,
                details: invalid ? "Invalid protobuf request" : "gRPC request failed",
              });
            }
          }
        },
      },
    );
  };
}
