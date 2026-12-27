import type { WsEventContext } from "@efkit/messaging-ws";
import type * as Schema from "effect/Schema";
import { MessageLifecycle, Middleware, OnStage } from "@efkit/events";
import * as Effect from "effect/Effect";
import { decodeCompiled } from "../../runtime/decode.js";

@Middleware()
export class WsPayloadMiddleware {
  @OnStage(MessageLifecycle, "validate")
  validate(context: WsEventContext, options: { readonly model: Schema.Constraint }) {
    return decodeCompiled(options.model, context.message).pipe(
      Effect.tap((payload) =>
        Effect.sync(() => {
          context.payload = payload;
        }),
      ),
    );
  }
}
