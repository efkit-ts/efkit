import type { WsEventContext } from "@efkit/messaging-ws";
import { MessageLifecycle, Middleware, OnStage } from "@efkit/events";
import { Effect, Schema } from "effect";

@Middleware()
export class WsPayloadMiddleware {
  @OnStage(MessageLifecycle, "validate")
  validate(context: WsEventContext, options: { readonly model: Schema.Constraint }) {
    return Schema.decodeUnknownEffect(options.model)(context.message).pipe(
      Effect.tap((payload) =>
        Effect.sync(() => {
          context.payload = payload;
        }),
      ),
    );
  }
}
