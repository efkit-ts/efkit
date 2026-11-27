import type { EventLifecycle } from "@effex/events";
import { Middleware, OnStage } from "@effex/events";
import { Effect } from "effect";
import type { GrpcDispatchContext } from "../types/dispatch.js";
import { InvalidGrpcPayload } from "../errors/invalid-payload.js";
import { GrpcLifecycle } from "../events/method-lifecycle.js";

const bound = new WeakMap<EventLifecycle, typeof GrpcPayloadMiddleware>();

@Middleware()
export class GrpcPayloadMiddleware {
  static forLifecycle(lifecycle: EventLifecycle): typeof GrpcPayloadMiddleware {
    const cached = bound.get(lifecycle);
    if (cached) {
      return cached;
    }
    @Middleware()
    class BoundPayload extends GrpcPayloadMiddleware {
      @OnStage(lifecycle, "validate")
      override validate(context: GrpcDispatchContext) {
        return super.validate(context);
      }
    }
    bound.set(lifecycle, BoundPayload);
    return BoundPayload;
  }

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
