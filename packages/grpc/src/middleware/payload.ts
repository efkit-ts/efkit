import { Middleware, OnStage } from "@effex/events";
import { Effect } from "effect";
import type { GrpcDispatchContext } from "../types/dispatch.js";
import { InvalidGrpcPayload } from "../errors/invalid-payload.js";
import { GrpcLifecycle } from "../events/method-lifecycle.js";

@Middleware()
export class GrpcPayloadMiddleware {
  @OnStage(GrpcLifecycle, "validate")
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
