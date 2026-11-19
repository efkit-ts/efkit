import { createToken } from "@effex/core/contracts";
import { MessageLifecycle, Middleware, OnStage } from "@effex/events";
import { Effect } from "effect";
import type { Schema } from "effect";
import type { MessagingEventContext } from "../types/messaging.js";

@Middleware()
export class MessagingEnvelope {
  static readonly decoder = createToken<
    ReturnType<typeof Schema.decodeUnknownEffect<Schema.Constraint>>
  >("messaging:decode-envelope");

  @OnStage(MessageLifecycle, "validate", { priority: Number.MAX_VALUE })
  validate(context: MessagingEventContext) {
    if (!context.store.has(MessagingEnvelope.decoder)) {
      return;
    }
    const decode = context.store.get(MessagingEnvelope.decoder);
    return Effect.map(decode(context.input), (message) => {
      Object.assign(context, { input: message, message });
    });
  }
}
