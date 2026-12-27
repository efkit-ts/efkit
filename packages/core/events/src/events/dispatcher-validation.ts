import { Middleware, OnStage } from "@efkit/event-bus";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EventContext, EventLifecycle, HandlerClass } from "../types/events.js";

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
