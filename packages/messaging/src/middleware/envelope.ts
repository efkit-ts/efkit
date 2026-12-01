import type { Schema } from "effect";
import { createToken } from "@effex/core/contracts";
import { EventPriority, MessageLifecycle, Middleware, OnStage } from "@effex/events";
import { Effect } from "effect";
import type { MessagingEventContext } from "../types/messaging.js";

@Middleware()
export class MessagingEnvelope {
  static readonly decoder = createToken<
    ReturnType<typeof Schema.decodeUnknownEffect<Schema.Constraint>>
  >("messaging:decode-envelope");

  @OnStage(MessageLifecycle, "validate", { priority: EventPriority.FIRST })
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
