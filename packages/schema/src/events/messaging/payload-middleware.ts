import type { MessagingEventContext } from "@effex/messaging";
import { MessageLifecycle, Middleware, OnStage } from "@effex/events";
import { Effect, Schema } from "effect";

@Middleware()
export class MessagingPayloadMiddleware {
  @OnStage(MessageLifecycle, "validate")
  validate(context: MessagingEventContext, options: { readonly model: Schema.Constraint }) {
    return Schema.decodeUnknownEffect(options.model)(context.message).pipe(
      Effect.tap((payload) =>
        Effect.sync(() => {
          context.payload = payload;
        }),
      ),
    );
  }
}
