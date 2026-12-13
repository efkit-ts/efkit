import { Effect, Schema } from "effect";
import type { EventContext, EventLifecycle, HandlerClass } from "../types/events.js";
import { Middleware } from "../decorators/middleware.js";
import { OnStage } from "../decorators/on-stage.js";

export function dispatcherValidation(
  lifecycle: EventLifecycle,
  schemas: ReadonlyMap<HandlerClass, Schema.Constraint>,
) {
  @Middleware()
  class DispatcherValidation {
    @OnStage(lifecycle, "validate")
    validate(context: EventContext<unknown> & { readonly handler?: HandlerClass }) {
      const schema =
        Object.hasOwn(context, "handler") && context.handler
          ? schemas.get(context.handler)
          : undefined;
      if (!schema) {
        // Module middleware can also see other registrations sharing this lifecycle.
        return Effect.void;
      }
      return Effect.asVoid(
        Effect.tap(Schema.decodeUnknownEffect(schema)(context.input), (payload) =>
          Effect.sync(() => {
            context.payload = payload;
          }),
        ),
      );
    }
  }
  return DispatcherValidation;
}
