import { Middleware, OnStage } from "@effex/events";
import { RpcLifecycle } from "@effex/rpc";
import { Effect } from "effect";
import type { GrpcDispatchContext } from "../types/dispatch.js";
import { InvalidGrpcPayload } from "../errors/invalid-payload.js";

@Middleware()
export class GrpcPayloadMiddleware {
  @OnStage(RpcLifecycle, "validate")
  validate(context: GrpcDispatchContext) {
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
}
