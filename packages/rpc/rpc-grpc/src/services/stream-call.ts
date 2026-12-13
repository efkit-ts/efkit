import type { handleClientStreamingCall, sendUnaryData, ServerReadableStream } from "@grpc/grpc-js";
import type { Context } from "effect";
import type { Buffer } from "node:buffer";
import { status } from "@grpc/grpc-js";
import { Cause, Effect, Exit, Stream } from "effect";
import type { GrpcMethod } from "../types/grpc.js";
import { InvalidGrpcPayload } from "../errors/invalid-payload.js";

type Call = ServerReadableStream<Buffer, Buffer>;
type GrpcRequest = { readonly method: GrpcMethod; readonly metadata: Call["metadata"] };

/**
 * Adapts one client-streaming call to the existing RPC lifecycle.
 */
export function streamCall(
  environment: Context.Context<never>,
  ready: Effect.Effect<void, unknown>,
  method: GrpcMethod,
  execute: (
    request: GrpcRequest,
    messages: Stream.Stream<Uint8Array, unknown>,
  ) => Effect.Effect<Buffer, unknown>,
): handleClientStreamingCall<Buffer, Buffer> {
  const run = Effect.runCallbackWith(environment);
  return (call, callback) => {
    if (call.cancelled) {
      return;
    }
    const abort = new AbortController();
    const cancel = () => abort.abort();
    call.once("cancelled", cancel);
    const messages = requestMessages(call);
    run(
      Effect.andThen(
        ready,
        Effect.suspend(() => execute({ method, metadata: call.metadata }, messages)),
      ),
      {
        signal: abort.signal,
        onExit: (exit) => {
          call.removeListener("cancelled", cancel);
          if (!call.cancelled) {
            if (Exit.isSuccess(exit)) {
              callback(null, exit.value);
            } else {
              respondFailure(callback, exit.cause);
            }
          }
        },
      },
    );
  };
}

function requestMessages(call: Call): Stream.Stream<Uint8Array, unknown> {
  const messages: AsyncIterable<Uint8Array> = {
    [Symbol.asyncIterator]: () => call.iterator({ destroyOnReturn: false }),
  };
  return Stream.fromAsyncIterable(messages, (error) => error);
}

function respondFailure(callback: sendUnaryData<Buffer>, cause: Cause.Cause<unknown>) {
  const invalid = Cause.squash(cause) instanceof InvalidGrpcPayload;
  callback({
    code: invalid ? status.INVALID_ARGUMENT : status.INTERNAL,
    details: invalid ? "Invalid protobuf request" : "gRPC request failed",
  });
}
