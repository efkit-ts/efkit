import { Middleware, OnStage } from "@efkit/events";
import { RpcLifecycle } from "@efkit/rpc";
import { Effect, Stream } from "effect";
import type { GrpcDispatchContext, GrpcStreamDispatchContext } from "../types/dispatch.js";
import { InvalidGrpcPayload } from "../errors/invalid-payload.js";

@Middleware()
export class GrpcPayloadMiddleware {
  @OnStage(RpcLifecycle, "validate")
  validate(context: GrpcDispatchContext | GrpcStreamDispatchContext) {
    return "messages" in context ? decodeStream(context) : decodeUnary(context);
  }
}

function decodeUnary(context: GrpcDispatchContext) {
  return Effect.try({
    try: () => {
      context.payload = {
        metadata: context.request.metadata,
        data: context.decode(context.bytes),
      };
    },
    catch: (cause) => new InvalidGrpcPayload({ cause }),
  });
}

function decodeStream(context: GrpcStreamDispatchContext) {
  context.payload = {
    metadata: context.request.metadata,
    data: context.messages.pipe(
      Stream.mapEffect((bytes) =>
        Effect.try({
          try: () => context.decode(bytes),
          catch: (cause) => new InvalidGrpcPayload({ cause }),
        }),
      ),
    ),
  };
  return Effect.void;
}
